/**
 * Bareeq V60 story — scene 1: GRIND.
 *
 * This module is built as a separate, lazily loaded bundle
 * (dist/assets/ritual/v60-grind.js) so Three.js never reaches the storefront,
 * checkout or staff bundles. The host component (v60-grind.tsx in
 * features/home) decides whether the device should load it at all.
 *
 * Art direction: a real grinder (CC0 scan-quality GLB), roasted beans with a
 * proper crease/oil sheen, glass that reflects the studio HDR instead of
 * refracting a transparent canvas, and particle grounds that pile up in the
 * container. The canvas is transparent so Bareeq's own parchment/maroon
 * section stays the background — the render is art-directed from the reference,
 * never used as a flattened backdrop.
 */
import {
  Component,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  type ReactNode,
} from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment } from '@react-three/drei/core/Environment.js';
import { useGLTF } from '@react-three/drei/core/Gltf.js';
import * as THREE from 'three';

type GSAP = typeof import('gsap').gsap;
type ScrollTriggerPlugin = typeof import('gsap/ScrollTrigger').ScrollTrigger;

export interface GrindMountOptions {
  /** Same gsap / ScrollTrigger instances as the page so pins stay in sync. */
  gsap: GSAP;
  ScrollTrigger: ScrollTriggerPlugin;
  /** `.v60-story` — the tall section that drives progress. */
  section: HTMLElement;
  /** `.v60-stage` — the sticky viewport-sized child. */
  stage: HTMLElement;
  /** Low-power tuning: fewer particles, lower DPR, no directional shadow. */
  lite: boolean;
  assetBase: string;
  onReady: () => void;
  onFail: () => void;
}

export interface GrindHandle {
  setActive: (active: boolean) => void;
  dispose: () => void;
}

/** Share of the whole section's scroll that the grind scene owns. */
const GRIND_END = 0.26;

const motion = { progress: 0 };

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smooth = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** Deterministic pseudo-random so particles never reshuffle between renders. */
const rnd = (i: number, s = 0) => {
  const n = Math.sin(i * 127.1 + s * 311.7 + 74.7) * 43758.5453;
  return n - Math.floor(n);
};

/* ───────────────────────── procedural textures ───────────────────────── */

function valueNoise(x: number, y: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const xf = x - xi;
  const yf = y - yi;
  const u = xf * xf * (3 - 2 * xf);
  const v = yf * yf * (3 - 2 * yf);
  const h = (a: number, b: number) => rnd(a * 57 + b * 131, seed);
  const top = h(xi, yi) * (1 - u) + h(xi + 1, yi) * u;
  const bottom = h(xi, yi + 1) * (1 - u) + h(xi + 1, yi + 1) * u;
  return top * (1 - v) + bottom * v;
}

/** Grayscale fractal noise as a texture (bump / mottling). */
function noiseTexture(
  size: number,
  seed: number,
  scaleX: number,
  scaleY: number,
  low: number,
  high: number,
) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(size, size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let value = 0;
      let amp = 0.5;
      let fx = scaleX;
      let fy = scaleY;
      for (let o = 0; o < 4; o++) {
        value += amp * valueNoise((x / size) * fx, (y / size) * fy, seed + o);
        amp *= 0.5;
        fx *= 2.1;
        fy *= 2.1;
      }
      const c = Math.round((low + (high - low) * value) * 255);
      const k = (y * size + x) * 4;
      image.data[k] = image.data[k + 1] = image.data[k + 2] = c;
      image.data[k + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function softSprite() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,0.9)');
  g.addColorStop(0.45, 'rgba(255,255,255,0.28)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(canvas);
}

/* ───────────────────────────── coffee bean ───────────────────────────── */

/**
 * A roasted bean: ellipsoid, flattened on one face, with an S-shaped centre
 * crease and a slight curl along its length. Long axis is Y, crease faces +Z.
 */
function createBeanGeometry(segments: number) {
  const geometry = new THREE.SphereGeometry(
    1,
    segments,
    Math.round(segments * 0.7),
  );
  const position = geometry.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < position.count; i++) {
    const sx = position.getX(i);
    const sy = position.getY(i);
    const sz = position.getZ(i);
    const taper = 1 - 0.16 * sy * sy;
    let x = sx * 0.5 * taper;
    const y = sy * 0.78;
    let z = sz * 0.36 * taper;
    // S-curved crease running along the flat face.
    const centre = Math.sin(sy * 2.3) * 0.075;
    const d = (x - centre) / 0.07;
    const crease = Math.exp(-d * d) * (1 - Math.pow(Math.abs(sy), 5));
    if (sz > 0) {
      z *= 0.78;
      z -= crease * 0.085 * Math.min(1, sz * 2.2);
    } else {
      z *= 1.08;
    }
    // Gentle curl so no two ends look machined.
    z -= 0.07 * sy * sy;
    x += 0.02 * sy;
    position.setXYZ(i, x, y, z);
  }
  geometry.computeVertexNormals();
  geometry.scale(0.105, 0.105, 0.105);
  return geometry;
}

function useBeanMaterial() {
  return useMemo(() => {
    const bump = noiseTexture(128, 3, 7, 14, 0.15, 0.95);
    bump.repeat.set(1.5, 1);
    const mottle = noiseTexture(128, 11, 5, 9, 0.72, 1);
    mottle.colorSpace = THREE.SRGBColorSpace;
    return new THREE.MeshPhysicalMaterial({
      color: '#ffffff',
      map: mottle,
      bumpMap: bump,
      bumpScale: 0.12,
      roughness: 0.56,
      metalness: 0,
      clearcoat: 0.22,
      clearcoatRoughness: 0.4,
      envMapIntensity: 0.38,
    });
  }, []);
}

const BEAN_COLORS = ['#1c0d06', '#26120a', '#321a0d', '#3d2110', '#220f07'];

/* ──────────────────────────── particle layers ────────────────────────── */

// Local coordinates of the grinder at scale 10 (see GLB inspection).
const HOPPER_FLOOR = 2.62;
const CHUTE_Y = 1.2;
const CHUTE_Z = 0.7;
const GROUND_BASE = 0.22;

function Beans({
  lite,
  material,
}: {
  lite: boolean;
  material: THREE.Material;
}) {
  const falling = lite ? 16 : 30;
  const resting = lite ? 70 : 125;
  const count = falling + resting;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(() => createBeanGeometry(lite ? 22 : 36), [lite]);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colour = useMemo(() => new THREE.Color(), []);

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    for (let i = 0; i < count; i++) {
      colour.set(BEAN_COLORS[Math.floor(rnd(i, 5) * BEAN_COLORS.length)]);
      colour.offsetHSL(0, 0, (rnd(i, 6) - 0.5) * 0.04);
      m.setColorAt(i, colour);
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [count, colour]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const time = clock.elapsedTime;
    const g = clamp01(motion.progress / GRIND_END);
    const drain = smooth(0.1, 0.96, g);
    const pileTop = HOPPER_FLOOR + 0.46 - drain * 0.62;
    // The pour eases in, then stops once the hopper is full and grinding takes over.
    const pour = (0.4 + 0.6 * smooth(0, 0.2, g)) * (1 - smooth(0.58, 0.76, g));

    for (let i = 0; i < falling; i++) {
      const cycle = 1.9 + rnd(i, 1) * 1.3;
      const u = ((time + rnd(i, 2) * cycle) % cycle) / cycle;
      const alive = i / falling < pour;
      const fall = Math.min(1, u / 0.82);
      const radius = Math.sqrt(rnd(i, 3)) * 0.34;
      const angle = rnd(i, 4) * Math.PI * 2;
      const startY = 5.2 + rnd(i, 8) * 0.5;
      const y = startY + (pileTop - startY) * fall * fall;
      const sink = u > 0.82 ? 1 - (u - 0.82) / 0.18 : 1;
      dummy.position.set(
        Math.cos(angle) * radius * (0.6 + 0.4 * fall),
        y,
        Math.sin(angle) * radius * (0.6 + 0.4 * fall),
      );
      dummy.rotation.set(
        rnd(i, 9) * 6 + time * (1.2 + rnd(i, 10) * 2.2),
        rnd(i, 11) * 6 + time * 0.8,
        rnd(i, 12) * 6,
      );
      dummy.scale.setScalar(alive ? Math.max(0.0001, sink) : 0.0001);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }

    for (let i = 0; i < resting; i++) {
      const k = falling + i;
      const ring = Math.sqrt((i + 0.5) / resting);
      const angle = i * 2.39996;
      const mound = (1 - ring * ring) * 0.34 + rnd(i, 20) * 0.12;
      const y = HOPPER_FLOOR + mound - drain * 0.62;
      const wall = 0.34 + Math.max(0, y - HOPPER_FLOOR) * 0.1;
      const r = Math.min(ring * 0.5, wall);
      dummy.position.set(Math.cos(angle) * r, y, Math.sin(angle) * r);
      dummy.rotation.set(rnd(i, 21) * 6, rnd(i, 22) * 6, rnd(i, 23) * 6);
      dummy.scale.setScalar(
        y < HOPPER_FLOOR - 0.04 ? 0.0001 : 0.92 + rnd(i, 24) * 0.2,
      );
      dummy.updateMatrix();
      m.setMatrixAt(k, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, material, count]}
      frustumCulled={false}
    />
  );
}

const GROUND_COLORS = ['#2f180b', '#3d2010', '#4b2915', '#5a3319', '#35190c'];

function Grounds({ lite }: { lite: boolean }) {
  const count = lite ? 260 : 620;
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const colour = useMemo(() => new THREE.Color(), []);
  const geometry = useMemo(() => {
    const g = new THREE.IcosahedronGeometry(1, 0);
    g.scale(1, 0.7, 0.85);
    return g;
  }, []);

  useEffect(() => {
    const m = mesh.current;
    if (!m) return;
    for (let i = 0; i < count; i++) {
      colour.set(GROUND_COLORS[Math.floor(rnd(i, 30) * GROUND_COLORS.length)]);
      m.setColorAt(i, colour);
    }
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
  }, [count, colour]);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame(({ clock }) => {
    const m = mesh.current;
    if (!m) return;
    const time = clock.elapsedTime;
    const g = clamp01(motion.progress / GRIND_END);
    const flow = smooth(0.1, 0.2, g) * (1 - smooth(0.93, 1, g));
    const pileTop = GROUND_BASE + 0.4 * (0.25 + 0.95 * smooth(0.12, 0.95, g));
    for (let i = 0; i < count; i++) {
      const cycle = 0.42 + rnd(i, 31) * 0.3;
      const u = ((time + rnd(i, 32) * cycle) % cycle) / cycle;
      const on = i / count < flow;
      const spread = 0.012 + u * 0.05;
      const a = rnd(i, 33) * Math.PI * 2;
      const rr = Math.sqrt(rnd(i, 34)) * spread;
      dummy.position.set(
        Math.cos(a) * rr * 1.4,
        CHUTE_Y + (pileTop - CHUTE_Y) * u * u,
        CHUTE_Z + Math.sin(a) * rr,
      );
      dummy.rotation.set(time * 6 + i, time * 4, i * 2);
      const size = 0.007 + rnd(i, 35) * 0.012;
      dummy.scale.setScalar(on ? size : 0.00001);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
    }
    m.instanceMatrix.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={mesh}
      args={[geometry, undefined, count]}
      frustumCulled={false}
    >
      <meshStandardMaterial roughness={0.95} metalness={0} flatShading />
    </instancedMesh>
  );
}

/** Fine airborne dust around the chute — the haze real grinders throw. */
function Dust({ lite }: { lite: boolean }) {
  const count = lite ? 28 : 64;
  const points = useRef<THREE.Points>(null);
  const sprite = useMemo(softSprite, []);
  const positions = useMemo(() => new Float32Array(count * 3), [count]);
  useEffect(() => () => sprite.dispose(), [sprite]);
  useFrame(({ clock }) => {
    const p = points.current;
    if (!p) return;
    const g = clamp01(motion.progress / GRIND_END);
    const flow = smooth(0.12, 0.25, g) * (1 - smooth(0.93, 1, g));
    const time = clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const u = (time * 0.16 + rnd(i, 40)) % 1;
      positions[i * 3] = (rnd(i, 41) - 0.5) * (0.3 + u * 0.35);
      positions[i * 3 + 1] = GROUND_BASE + 0.3 + u * 0.75;
      positions[i * 3 + 2] = CHUTE_Z + (rnd(i, 42) - 0.5) * (0.25 + u * 0.2);
    }
    (p.geometry.attributes.position as THREE.BufferAttribute).needsUpdate =
      true;
    (p.material as THREE.PointsMaterial).opacity = 0.2 * flow;
  });
  return (
    <points ref={points} frustumCulled={false} renderOrder={4}>
      <bufferGeometry>
        <bufferAttribute
          attach="attributes-position"
          args={[positions, 3]}
          count={count}
        />
      </bufferGeometry>
      <pointsMaterial
        map={sprite}
        size={0.22}
        sizeAttenuation
        transparent
        opacity={0}
        depthWrite={false}
        color="#a8794c"
      />
    </points>
  );
}

/* ─────────────────────────────── grinder ─────────────────────────────── */

const GLASS_RE = /Smoked clear|Clear grounds/i;
const HIDDEN_RE = /Hopper[ _]lid|Coffee[ _]beans|Mains[ _]/i;

function toPhysical(
  source: THREE.MeshStandardMaterial,
  extra: THREE.MeshPhysicalMaterialParameters,
) {
  return new THREE.MeshPhysicalMaterial({
    name: source.name,
    color: source.color,
    map: source.map,
    normalMap: source.normalMap,
    roughnessMap: source.roughnessMap,
    metalnessMap: source.metalnessMap,
    aoMap: source.aoMap,
    emissive: source.emissive,
    emissiveMap: source.emissiveMap,
    roughness: source.roughness,
    metalness: source.metalness,
    ...extra,
  });
}

function glassMaterial(opacity: number, tint: string) {
  // Reflection-led glass. Real transmission would refract the *transparent*
  // canvas clear colour and turn grey, so the glass is a thin, high-clearcoat
  // shell that picks up the studio HDR — beans stay crisp behind it.
  return new THREE.MeshPhysicalMaterial({
    color: tint,
    roughness: 0.035,
    metalness: 0,
    ior: 1.5,
    transparent: true,
    opacity,
    clearcoat: 1,
    clearcoatRoughness: 0.03,
    specularIntensity: 1,
    envMapIntensity: 1.5,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
}

function Grinder({
  lite,
  assetBase,
  onFrame,
}: {
  lite: boolean;
  assetBase: string;
  onFrame: () => void;
}) {
  const { scene } = useGLTF(`${assetBase}grinder.glb`);
  const beanMaterial = useBeanMaterial();
  const growMesh = useRef<THREE.Object3D | null>(null);
  const growBase = useRef(0);

  const model = useMemo(() => {
    const clone = scene.clone(true);
    clone.updateMatrixWorld(true);
    clone.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      object.receiveShadow = true;
      const label = object.name.replace(/_/g, ' ');
      if (HIDDEN_RE.test(label)) {
        object.visible = false;
        return;
      }
      if (/^Ground coffee/i.test(label)) {
        growMesh.current = object;
        growBase.current = new THREE.Box3().setFromObject(object).min.y;
      }
      const sources = Array.isArray(object.material)
        ? object.material
        : [object.material];
      const next = sources.map((raw) => {
        const source = raw as THREE.MeshStandardMaterial;
        if (GLASS_RE.test(source.name)) {
          object.renderOrder = 6;
          return glassMaterial(
            /grounds/i.test(source.name) ? 0.16 : 0.14,
            '#e4d6c0',
          );
        }
        if (/Brushed stainless|Satin stainless/i.test(source.name)) {
          return toPhysical(source, {
            metalness: 1,
            roughness: 0.34,
            anisotropy: 0.75,
            anisotropyRotation: Math.PI / 2,
            envMapIntensity: 1.5,
          });
        }
        if (/Gloss black|Glossy white/i.test(source.name)) {
          return toPhysical(source, {
            clearcoat: 1,
            clearcoatRoughness: 0.08,
            envMapIntensity: 1.25,
          });
        }
        if (
          /Textured black|Charcoal|Black plastic|Black rubber/i.test(
            source.name,
          )
        ) {
          return toPhysical(source, {
            roughness: Math.max(0.42, source.roughness),
            clearcoat: 0.28,
            clearcoatRoughness: 0.45,
            envMapIntensity: 0.9,
          });
        }
        if (/Ground coffee/i.test(source.name)) {
          const dark = toPhysical(source, {
            roughness: 1,
            envMapIntensity: 0.25,
          });
          dark.color.multiplyScalar(0.5);
          return dark;
        }
        const material = source.clone();
        material.envMapIntensity = 0.9;
        return material;
      });
      object.material = next.length === 1 ? next[0] : next;
    });
    return clone;
  }, [scene]);

  const group = useRef<THREE.Group>(null);
  const slide = useRef<THREE.Group>(null);
  const frames = useRef(0);
  useFrame(({ clock }, delta) => {
    const g = clamp01(motion.progress / GRIND_END);
    const flow = smooth(0.1, 0.2, g) * (1 - smooth(0.93, 1, g));
    const time = clock.elapsedTime;

    const k = 1 - Math.exp(-delta * 4);

    if (group.current) {
      // A touch of turntable drift + the faint chatter of a running motor.
      group.current.rotation.y = THREE.MathUtils.lerp(
        group.current.rotation.y,
        -0.42 + g * 0.5,
        k,
      );
      group.current.position.x = Math.sin(time * 71) * 0.0035 * flow;
      group.current.position.y = Math.sin(time * 83) * 0.0025 * flow;
    }
    if (growMesh.current) {
      // Ground coffee swells in the bin as the grind progresses.
      const s = 0.25 + 0.95 * smooth(0.12, 0.95, g);
      growMesh.current.scale.y = s;
      growMesh.current.position.y = growBase.current * (1 - s);
    }
    if (slide.current) {
      // The grinder slides out left as the brewing set arrives from the right.
      const leave = smooth(0.24, 0.34, motion.progress);
      slide.current.position.x = -9 * leave;
      slide.current.visible = leave < 1;
    }
    if (frames.current < 3 && ++frames.current === 3) onFrame();
  });

  return (
    <group ref={slide}>
      <GroundShadow />
      <group ref={group} rotation={[0, -0.42, 0]}>
        <primitive object={model} scale={10} />
        <Beans lite={lite} material={beanMaterial} />
        <Grounds lite={lite} />
        <Dust lite={lite} />
      </group>
    </group>
  );
}

/* ───────────────────────── scene 2: POUR & BLOOM ─────────────────────── */

const SET_SCALE = 16;

const windowed = (p: number, a: number, b: number, c: number, d: number) =>
  smooth(a, b, p) * (1 - smooth(c, d, p));
/** First pour, a bloom rest, then the long steady pour. */
const pourAt = (p: number) =>
  Math.max(
    windowed(p, 0.385, 0.4, 0.45, 0.465),
    windowed(p, 0.52, 0.535, 0.7, 0.725),
  );
const wetAt = (p: number) => smooth(0.39, 0.46, p);
const levelAt = (p: number) => smooth(0.45, 0.75, p);

/** Camera path across the whole story, interpolated between key frames. */
const CAMERA_KEYS: { p: number; pos: number[]; look: number[] }[] = [
  { p: 0, pos: [2.0, 3.0, 10.4], look: [0, 2.6, 0.1] },
  { p: 0.13, pos: [2.7, 2.2, 8.6], look: [0, 2.0, 0.25] },
  { p: 0.24, pos: [2.2, 1.6, 7.4], look: [0, 1.25, 0.45] },
  { p: 0.34, pos: [1.8, 3.4, 10.4], look: [0, 2.1, 0] },
  { p: 0.4, pos: [0.5, 7.6, 3.0], look: [0, 3.2, 0] },
  { p: 0.5, pos: [0.9, 7.0, 3.8], look: [0, 3.1, 0] },
  { p: 0.6, pos: [3.8, 5.6, 11.6], look: [1.5, 2.8, 0] },
  { p: 0.76, pos: [3.4, 5.0, 12.2], look: [1.1, 2.6, 0] },
  { p: 1, pos: [3.4, 5.0, 12.2], look: [1.1, 2.6, 0] },
];

function Rig({ lite }: { lite: boolean }) {
  const pos = useMemo(() => new THREE.Vector3(), []);
  const look = useMemo(() => new THREE.Vector3(), []);
  const target = useMemo(() => new THREE.Vector3(0, 2.6, 0.1), []);
  useFrame(({ camera }, delta) => {
    const p = clamp01(motion.progress);
    let i = 0;
    while (i < CAMERA_KEYS.length - 2 && p > CAMERA_KEYS[i + 1].p) i++;
    const a = CAMERA_KEYS[i];
    const b = CAMERA_KEYS[i + 1];
    const t = smooth(a.p, b.p, p);
    pos.set(
      THREE.MathUtils.lerp(a.pos[0], b.pos[0], t),
      THREE.MathUtils.lerp(a.pos[1], b.pos[1], t),
      THREE.MathUtils.lerp(a.pos[2], b.pos[2], t) + (lite ? 0.9 : 0),
    );
    look.set(
      THREE.MathUtils.lerp(a.look[0], b.look[0], t),
      THREE.MathUtils.lerp(a.look[1], b.look[1], t),
      THREE.MathUtils.lerp(a.look[2], b.look[2], t),
    );
    const k = 1 - Math.exp(-delta * 4);
    camera.position.lerp(pos, k);
    target.lerp(look, k);
    camera.lookAt(target);
  });
  return null;
}

/**
 * Top-down view of coffee grounds wetted by the bloom: a swirl of dark grounds,
 * tan foam and tiny bubbles, painted in polar coordinates onto a dome.
 */
function bedTexture(size: number) {
  const w = size;
  const h = size / 2;
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(w, h);
  const fbm = (x: number, y: number, seed: number) =>
    0.55 * valueNoise(x, y, seed) +
    0.3 * valueNoise(x * 2.1, y * 2.1, seed + 1) +
    0.15 * valueNoise(x * 4.3, y * 4.3, seed + 2);
  const mix = (a: number[], b: number[], t: number) =>
    a.map((v, i) => v + (b[i] - v) * t);
  for (let y = 0; y < h; y++) {
    const r = y / h;
    for (let x = 0; x < w; x++) {
      const a = (x / w) * Math.PI * 2 + r * 3.4;
      const k = 2 + r * 5;
      const grain = fbm(Math.cos(a) * k + 9, Math.sin(a) * k + 9, 4);
      const foamNoise = fbm(
        Math.cos(a) * (3 + r * 6),
        Math.sin(a) * (3 + r * 6),
        17,
      );
      const foam = smooth(0.5, 0.68, foamNoise) * smooth(0.12, 0.7, r);
      const bubbles = smooth(
        0.78,
        0.9,
        valueNoise(
          Math.cos(a) * 26 * (0.4 + r),
          Math.sin(a) * 26 * (0.4 + r),
          31,
        ),
      );
      let c = mix([36, 17, 9], [84, 48, 24], grain);
      c = mix(c, [196, 150, 100], foam * 0.85);
      c = mix(c, [232, 205, 160], bubbles * 0.55);
      // Wet, caramel-coloured ring where grounds meet the paper.
      c = mix(c, [150, 92, 44], smooth(0.9, 1, r) * 0.8);
      const idx = (y * w + x) * 4;
      image.data[idx] = c[0];
      image.data[idx + 1] = c[1];
      image.data[idx + 2] = c[2];
      image.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function streamTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 32;
  canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  for (let y = 0; y < 128; y++) {
    const v = 128 + Math.sin(y * 0.35) * 60 + (rnd(y, 3) - 0.5) * 40;
    ctx.fillStyle = `rgb(${v},${v},${v})`;
    ctx.fillRect(0, y, 32, 1);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  return texture;
}

/** Smooth a polyline of (radius, height) control points into a lathe profile. */
function smoothProfile(points: [number, number][], samples: number) {
  const curve = new THREE.SplineCurve(
    points.map(([r, y]) => new THREE.Vector2(r, y)),
  );
  return curve
    .getPoints(samples)
    .map((v) => new THREE.Vector2(Math.max(0, v.x), v.y));
}

const tube = (points: number[][], radius: number, segments = 48) =>
  new THREE.TubeGeometry(
    new THREE.CatmullRomCurve3(
      points.map(([x, y, z = 0]) => new THREE.Vector3(x, y, z)),
    ),
    segments,
    radius,
    12,
    false,
  );

/**
 * Smooth, photographic V60 hardware built from lathe profiles (units: metres).
 * White ceramic cone with spiral ribs, round glass server, slim stainless
 * gooseneck — modelled after the reference photo, not the low-poly stand-ins.
 */
function buildHardware() {
  // ── glass server ───────────────────────────────────────────────────────
  const serverProfile = smoothProfile(
    [
      [0.0, 0.0],
      [0.04, 0.0],
      [0.054, 0.008],
      [0.0635, 0.03],
      [0.0665, 0.056],
      [0.0615, 0.088],
      [0.049, 0.116],
      [0.0405, 0.134],
      [0.0405, 0.146],
      [0.046, 0.152],
    ],
    90,
  );
  const server = new THREE.LatheGeometry(serverProfile, 72);
  const serverHandle = tube(
    [
      [0.058, 0.122],
      [0.092, 0.118],
      [0.108, 0.082],
      [0.094, 0.046],
      [0.066, 0.04],
    ],
    0.0045,
  );
  const serverInnerR = (y: number) => {
    let best = serverProfile[0];
    for (const v of serverProfile)
      if (Math.abs(v.y - y) < Math.abs(best.y - y)) best = v;
    return Math.max(0.004, best.x - 0.0035);
  };
  const liquid = new THREE.LatheGeometry(
    serverProfile
      .filter((v) => v.y >= 0.006 && v.y <= 0.14)
      .map((v) => new THREE.Vector2(Math.max(0.001, v.x - 0.0035), v.y)),
    64,
  );

  // ── ceramic dripper ────────────────────────────────────────────────────
  const rimY = 0.226;
  const outerIdx: number[] = [];
  const profile: THREE.Vector2[] = [];
  const add = (r: number, y: number, outer = false) => {
    if (outer) outerIdx.push(profile.length);
    profile.push(new THREE.Vector2(r, y));
  };
  add(0.009, 0.15);
  add(0.012, 0.153);
  add(0.054, 0.1535);
  add(0.0585, 0.1565);
  add(0.0575, 0.1605);
  add(0.046, 0.1625);
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    add(0.024 + (0.0605 - 0.024) * t, 0.168 + (rimY - 0.168) * t, true);
  }
  add(0.0615, rimY + 0.001);
  add(0.0585, rimY + 0.002);
  add(0.0572, rimY - 0.001);
  for (let i = 1; i <= 10; i++) {
    const t = 1 - i / 10;
    add(0.011 + (0.0572 - 0.011) * t, 0.157 + (rimY - 0.001 - 0.157) * t);
  }
  const dripper = new THREE.LatheGeometry(profile, 96);
  const dp = dripper.attributes.position as THREE.BufferAttribute;
  // Spiral ribs on the outer cone, as on a real V60.
  for (let i = 0; i < dp.count; i++) {
    const j = i % profile.length;
    if (!outerIdx.includes(j)) continue;
    const x = dp.getX(i);
    const y = dp.getY(i);
    const z = dp.getZ(i);
    const angle = Math.atan2(z, x);
    const rib = 1 + 0.028 * Math.sin(angle * 14 + (y - 0.168) * 52);
    dp.setXYZ(i, x * rib, y, z * rib);
  }
  dripper.computeVertexNormals();
  const dripperHandle = tube(
    [
      [0.058, 0.205],
      [0.09, 0.2],
      [0.101, 0.178],
      [0.088, 0.16],
      [0.06, 0.158],
    ],
    0.0055,
  );

  // Wet paper cone with a wavy collar above the rim.
  const inner = (y: number) =>
    0.011 + ((y - 0.157) / (rimY - 0.001 - 0.157)) * (0.0572 - 0.011);
  const paperPoints: THREE.Vector2[] = [new THREE.Vector2(0.004, 0.158)];
  for (let i = 1; i <= 8; i++) {
    const y = 0.158 + ((rimY - 0.158) * i) / 8;
    paperPoints.push(new THREE.Vector2(inner(y) - 0.0009, y));
  }
  paperPoints.push(new THREE.Vector2(0.0598, rimY + 0.006));
  paperPoints.push(new THREE.Vector2(0.0622, rimY + 0.013));
  const paper = new THREE.LatheGeometry(paperPoints, 96);
  const pp = paper.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pp.count; i++) {
    const y = pp.getY(i);
    if (y <= rimY) continue;
    const x = pp.getX(i);
    const z = pp.getZ(i);
    const angle = Math.atan2(z, x);
    const wave =
      1 + 0.03 * Math.sin(angle * 11) + 0.014 * Math.sin(angle * 23 + 1);
    pp.setXYZ(i, x * wave, y + 0.004 * Math.sin(angle * 7), z * wave);
  }
  paper.computeVertexNormals();

  // ── gooseneck kettle (spout tip at the origin, body towards +x) ───────
  const body = new THREE.LatheGeometry(
    smoothProfile(
      [
        [0.0, -0.047],
        [0.046, -0.047],
        [0.056, -0.034],
        [0.057, 0.0],
        [0.054, 0.03],
        [0.046, 0.043],
        [0.034, 0.047],
      ],
      40,
    ),
    64,
  );
  const lid = new THREE.LatheGeometry(
    smoothProfile(
      [
        [0.0, 0.058],
        [0.01, 0.057],
        [0.02, 0.05],
        [0.036, 0.046],
        [0.04, 0.043],
      ],
      24,
    ),
    48,
  );
  const spout = tube(
    [
      [0.142, -0.07],
      [0.108, -0.05],
      [0.076, -0.016],
      [0.05, 0.01],
      [0.03, 0.02],
      [0.012, 0.014],
      [0.0, 0.0],
    ],
    0.0042,
    64,
  );
  const kettleHandle = tube(
    [
      [0.242, 0.032],
      [0.285, 0.022],
      [0.292, -0.035],
      [0.246, -0.062],
    ],
    0.0075,
  );

  return {
    server,
    serverHandle,
    serverInnerR,
    liquid,
    dripper,
    dripperHandle,
    paper,
    body,
    lid,
    spout,
    kettleHandle,
    rimY,
    bedY: rimY - 0.012,
    bedR: 0.0475,
    dripY: 0.15,
    floorY: 0.006,
  };
}

function BrewSet({ lite }: { lite: boolean }) {
  const stage = useRef<THREE.Group>(null);
  const pivot = useRef<THREE.Group>(null);
  const stream = useRef<THREE.Mesh>(null);
  const drip = useRef<THREE.Mesh>(null);
  const bed = useRef<THREE.Mesh>(null);
  const coffee = useRef<THREE.Mesh>(null);
  const surfaceDisc = useRef<THREE.Mesh>(null);
  const splash = useRef<THREE.InstancedMesh>(null);
  const steam = useRef<THREE.Points>(null);

  const rig = useMemo(() => ({ ...buildHardware(), cx: 0, cz: 0 }), []);
  useEffect(
    () => () => {
      for (const g of [
        rig.server,
        rig.serverHandle,
        rig.liquid,
        rig.dripper,
        rig.dripperHandle,
        rig.paper,
        rig.body,
        rig.lid,
        rig.spout,
        rig.kettleHandle,
      ])
        g.dispose();
    },
    [rig],
  );

  const materials = useMemo(() => {
    const flow = streamTexture();
    const bedMap = bedTexture(lite ? 256 : 512);
    const water = new THREE.MeshPhysicalMaterial({
      color: '#f3f7fa',
      roughness: 0.02,
      transparent: true,
      opacity: 0.55,
      clearcoat: 1,
      ior: 1.33,
      bumpMap: flow,
      bumpScale: 0.4,
      envMapIntensity: 2.2,
      depthWrite: false,
    });
    const liquid = new THREE.MeshPhysicalMaterial({
      color: '#2e1004',
      emissive: '#260a02',
      emissiveIntensity: 0.4,
      roughness: 0.06,
      transparent: true,
      opacity: 0.92,
      clearcoat: 1,
      clearcoatRoughness: 0.04,
      envMapIntensity: 1.6,
    });
    const bedMaterial = new THREE.MeshStandardMaterial({
      map: bedMap,
      roughness: 0.62,
      envMapIntensity: 0.5,
    });
    const paper = new THREE.MeshStandardMaterial({
      color: '#f6f0e4',
      roughness: 0.95,
      side: THREE.DoubleSide,
    });
    const clip = new THREE.Plane(new THREE.Vector3(0, -1, 0), 0);
    liquid.clippingPlanes = [clip];
    const surface = liquid.clone();
    surface.clippingPlanes = [];
    const ceramic = new THREE.MeshPhysicalMaterial({
      color: '#f3efe7',
      roughness: 0.24,
      clearcoat: 1,
      clearcoatRoughness: 0.08,
      envMapIntensity: 1.1,
    });
    const glass = glassMaterial(0.14, '#e8dcc8');
    const steel = new THREE.MeshPhysicalMaterial({
      color: '#85827d',
      metalness: 1,
      roughness: 0.44,
      anisotropy: 0.7,
      envMapIntensity: 1.5,
    });
    const rubber = new THREE.MeshStandardMaterial({
      color: '#2a2220',
      roughness: 0.6,
      envMapIntensity: 0.6,
    });
    const droplet = new THREE.MeshPhysicalMaterial({
      color: '#f1e4cf',
      roughness: 0.05,
      transparent: true,
      opacity: 0.7,
      clearcoat: 1,
      envMapIntensity: 1.6,
    });
    return {
      flow,
      bedMap,
      water,
      liquid,
      surface,
      clip,
      bedMaterial,
      paper,
      droplet,
      ceramic,
      glass,
      steel,
      rubber,
    };
  }, [lite]);
  useEffect(
    () => () => {
      materials.flow.dispose();
      materials.bedMap.dispose();
    },
    [materials],
  );

  const sprite = useMemo(softSprite, []);
  const steamPositions = useMemo(
    () => new Float32Array((lite ? 18 : 40) * 3),
    [lite],
  );
  const drops = lite ? 14 : 30;
  const dummy = useMemo(() => new THREE.Object3D(), []);

  useFrame(({ clock }, delta) => {
    const p = motion.progress;
    const t = clock.elapsedTime;
    const arrive = smooth(0.24, 0.34, p);
    const stageGroup = stage.current;
    if (!stageGroup) return;
    stageGroup.visible = arrive > 0 && p < 0.8;
    if (!stageGroup.visible) return;
    stageGroup.position.x = 9 * (1 - arrive);

    const pour = pourAt(p);
    const wet = wetAt(p);
    const level = levelAt(p);
    const { cx, cz, rimY, bedY, bedR, dripY, floorY } = rig;

    // Dome of wet grounds swelling during the bloom, then settling.
    const dome = 0.002 + wet * 0.016 * (1 - 0.45 * smooth(0.55, 0.72, p));
    const bedMesh = bed.current;
    if (bedMesh) {
      bedMesh.scale.set(bedR, dome, bedR);
      bedMesh.rotation.y += delta * (0.05 + 0.25 * pour);
      bedMesh.visible = p > 0.3;
    }

    // Kettle swings in, tilts, and traces slow circles over the bed.
    const kIn = smooth(0.3, 0.385, p) * (1 - smooth(0.72, 0.77, p));
    const k = kIn;
    const circle = Math.min(1, pour * 1.2);
    const px =
      cx +
      THREE.MathUtils.lerp(0.34, 0, k) +
      Math.sin(t * 1.6) * 0.006 * circle;
    const pz = cz + Math.cos(t * 1.6) * 0.006 * circle;
    const py =
      rimY + THREE.MathUtils.lerp(0.22, 0.09, k) + (1 - pour) * 0.012 * k;
    if (pivot.current) {
      pivot.current.visible = k > 0.01;
      pivot.current.position.set(px, py, pz);
      pivot.current.rotation.z = k * (0.08 + 0.2 * pour);
    }

    // Water stream: from the spout tip to the surface of the grounds.
    const surface = bedY + dome;
    const length = Math.max(0.001, py - surface);
    if (stream.current) {
      stream.current.visible = pour > 0.03;
      stream.current.position.set(px, surface + length / 2, pz);
      const width = (0.85 + 0.15 * Math.sin(t * 13)) * Math.sqrt(pour);
      stream.current.scale.set(width, length, width);
      materials.flow.offset.y -= delta * 2.4;
    }

    // Coffee dripping from the cone, filling the server.
    const column = level * 0.082;
    const levelY = floorY + column;
    materials.clip.constant = levelY * SET_SCALE;
    if (coffee.current) coffee.current.visible = column > 0.001;
    if (surfaceDisc.current) {
      surfaceDisc.current.visible = column > 0.001;
      const r = rig.serverInnerR(levelY) * 0.995;
      surfaceDisc.current.position.set(cx, levelY, cz);
      surfaceDisc.current.scale.set(r, r, 1);
    }
    if (drip.current) {
      const dripping = smooth(0.43, 0.47, p) * (1 - smooth(0.74, 0.78, p));
      const top = dripY + 0.004;
      const bottom = floorY + column;
      drip.current.visible = dripping > 0.05;
      const len = Math.max(0.001, top - bottom);
      drip.current.position.set(cx, bottom + len / 2, cz);
      drip.current.scale.set(
        0.8 + 0.3 * Math.sin(t * 9),
        len,
        0.8 + 0.3 * Math.sin(t * 9),
      );
    }

    // Splash droplets where the stream hits the bloom.
    const dm = splash.current;
    if (dm) {
      for (let i = 0; i < drops; i++) {
        const cycle = 0.55 + rnd(i, 50) * 0.5;
        const u = ((t + rnd(i, 51) * cycle) % cycle) / cycle;
        const a = rnd(i, 52) * Math.PI * 2;
        const speed = 0.012 + rnd(i, 53) * 0.03;
        const up = 0.05 + rnd(i, 54) * 0.06;
        const h = up * (4 * u * (1 - u));
        dummy.position.set(
          px + Math.cos(a) * speed * u * 4,
          surface + h,
          pz + Math.sin(a) * speed * u * 4,
        );
        dummy.scale.setScalar(
          pour > 0.1 ? 0.0011 + rnd(i, 55) * 0.0012 : 0.00001,
        );
        dummy.updateMatrix();
        dm.setMatrixAt(i, dummy.matrix);
      }
      dm.instanceMatrix.needsUpdate = true;
    }

    // Steam curling off the wet grounds.
    const st = steam.current;
    if (st) {
      const amount = wet * (1 - smooth(0.74, 0.8, p));
      const n = steamPositions.length / 3;
      for (let i = 0; i < n; i++) {
        const u = (t * 0.1 + rnd(i, 60)) % 1;
        steamPositions[i * 3] =
          cx +
          Math.sin(u * 7 + i) * 0.012 * (0.3 + u) +
          (rnd(i, 61) - 0.5) * 0.04;
        steamPositions[i * 3 + 1] = rimY + 0.01 + u * 0.16;
        steamPositions[i * 3 + 2] =
          cz +
          Math.cos(u * 6 + i) * 0.012 * (0.3 + u) +
          (rnd(i, 62) - 0.5) * 0.04;
      }
      (st.geometry.attributes.position as THREE.BufferAttribute).needsUpdate =
        true;
      (st.material as THREE.PointsMaterial).opacity = 0.2 * amount;
    }
  });

  const { cx, cz } = rig;
  return (
    <group ref={stage} visible={false}>
      <GroundShadow size={0.85} />
      <group scale={SET_SCALE}>
        <mesh
          geometry={rig.server}
          material={materials.glass}
          renderOrder={6}
        />
        <mesh
          geometry={rig.serverHandle}
          material={materials.glass}
          renderOrder={6}
        />
        <mesh geometry={rig.dripper} material={materials.ceramic} />
        <mesh geometry={rig.dripperHandle} material={materials.ceramic} />
        <mesh geometry={rig.paper} material={materials.paper} />
        <mesh
          ref={bed}
          position={[cx, rig.bedY, cz]}
          material={materials.bedMaterial}
        >
          <sphereGeometry args={[1, 56, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
        <mesh
          ref={coffee}
          geometry={rig.liquid}
          material={materials.liquid}
          renderOrder={5}
        />
        <mesh
          ref={surfaceDisc}
          material={materials.surface}
          rotation={[-Math.PI / 2, 0, 0]}
          renderOrder={5}
        >
          <circleGeometry args={[1, 48]} />
        </mesh>
        <mesh ref={drip} material={materials.liquid}>
          <cylinderGeometry args={[0.0007, 0.0006, 1, 8, 1, true]} />
        </mesh>
        <mesh ref={stream} material={materials.water} renderOrder={7}>
          <cylinderGeometry args={[0.0017, 0.0013, 1, 12, 1, true]} />
        </mesh>
        <instancedMesh
          ref={splash}
          args={[undefined, materials.droplet, drops]}
          frustumCulled={false}
        >
          <sphereGeometry args={[1, 8, 6]} />
        </instancedMesh>
        <points ref={steam} frustumCulled={false} renderOrder={8}>
          <bufferGeometry>
            <bufferAttribute
              attach="attributes-position"
              args={[steamPositions, 3]}
              count={steamPositions.length / 3}
            />
          </bufferGeometry>
          <pointsMaterial
            map={sprite}
            size={0.045}
            sizeAttenuation
            transparent
            opacity={0}
            depthWrite={false}
            color="#fff4e6"
          />
        </points>
        <group ref={pivot} visible={false}>
          <mesh
            geometry={rig.body}
            material={materials.steel}
            position={[0.185, -0.04, 0]}
          />
          <mesh
            geometry={rig.lid}
            material={materials.steel}
            position={[0.185, -0.04, 0]}
          />
          <mesh geometry={rig.spout} material={materials.steel} />
          <mesh geometry={rig.kettleHandle} material={materials.rubber} />
        </group>
      </group>
    </group>
  );
}

/** Soft radial falloff used for hand-placed ground shadows. */
function shadowTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    g.addColorStop(t, `rgba(0,0,0,${Math.pow(1 - t, 2.2).toFixed(3)})`);
  }
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(canvas);
}

/**
 * Grounding: a tight contact shadow plus a long soft one thrown away from the
 * key light, matching the soft window shadows in the reference. Drawn rather
 * than shadow-mapped so it costs almost nothing on phones and stays correct on
 * a transparent canvas.
 */
function GroundShadow({ size = 1 }: { size?: number }) {
  const map = useMemo(shadowTexture, []);
  useEffect(() => () => map.dispose(), [map]);
  const blob = (
    x: number,
    z: number,
    w: number,
    d: number,
    opacity: number,
    spin: number,
  ) => (
    <mesh
      position={[x, 0.004, z]}
      rotation={[-Math.PI / 2, 0, spin]}
      renderOrder={-1}
    >
      <planeGeometry args={[w, d]} />
      <meshBasicMaterial
        map={map}
        color="#2a120a"
        transparent
        opacity={opacity}
        depthWrite={false}
      />
    </mesh>
  );
  return (
    <>
      {blob(1.0 * size, -0.15 * size, 5.0 * size, 3.4 * size, 0.34, -0.45)}
      {blob(0, 0.05 * size, 3.3 * size, 3.6 * size, 0.7, 0.4)}
    </>
  );
}

function Scene({
  lite,
  assetBase,
  onFrame,
}: {
  lite: boolean;
  assetBase: string;
  onFrame: () => void;
}) {
  return (
    <>
      <ambientLight intensity={0.18} color="#fff3e2" />
      {/* Warm key from the upper left, like the window in the reference. */}
      <directionalLight
        position={[-4.5, 8, 6]}
        intensity={2.6}
        color="#ffe9cc"
      />
      {/* Cool-neutral rim to separate the black body from the cream wall. */}
      <directionalLight position={[5, 4, -4]} intensity={1.7} color="#fff6ea" />
      <Environment
        files={`${assetBase}studio-warm.hdr`}
        environmentIntensity={0.95}
        environmentRotation={[0, 0.9, 0]}
      />
      <Rig lite={lite} />
      <Grinder lite={lite} assetBase={assetBase} onFrame={onFrame} />
      <BrewSet lite={lite} />
    </>
  );
}

class Boundary extends Component<
  { children: ReactNode; onFail: () => void },
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    console.warn('[v60-grind] scene error, falling back to 2D:', error);
    this.props.onFail();
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

function GrindApp({
  lite,
  active,
  assetBase,
  onReady,
  onFail,
}: {
  lite: boolean;
  active: boolean;
  assetBase: string;
  onReady: () => void;
  onFail: () => void;
}) {
  return (
    <Boundary onFail={onFail}>
      <Suspense fallback={null}>
        <Canvas
          frameloop={active ? 'always' : 'never'}
          dpr={[1, lite ? 1.25 : 1.75]}
          gl={{
            alpha: true,
            antialias: !lite,
            powerPreference: 'high-performance',
            stencil: false,
          }}
          camera={{
            fov: lite ? 36 : 31,
            near: 0.1,
            far: 60,
            position: [2.0, 3.0, 10.4],
          }}
          onCreated={({ gl }) => {
            gl.localClippingEnabled = true;
            gl.setClearColor(0x000000, 0);
            gl.toneMapping = THREE.ACESFilmicToneMapping;
            gl.toneMappingExposure = 1.08;
            gl.domElement.addEventListener('webglcontextlost', (event) => {
              event.preventDefault();
              console.warn(
                '[v60-grind] WebGL context lost, falling back to 2D',
              );
              onFail();
            });
          }}
        >
          <Scene lite={lite} assetBase={assetBase} onFrame={onReady} />
        </Canvas>
      </Suspense>
    </Boundary>
  );
}

/* ───────────────────────────── public entry ──────────────────────────── */

export function mount(
  container: HTMLElement,
  options: GrindMountOptions,
): GrindHandle {
  const { gsap, ScrollTrigger, section, stage, lite, assetBase } = options;
  let active = true;
  let disposed = false;
  const root: Root = createRoot(container);
  const render = () =>
    root.render(
      <GrindApp
        lite={lite}
        active={active}
        assetBase={assetBase}
        onReady={options.onReady}
        onFail={options.onFail}
      />,
    );

  // One scrubbed tween ties the whole story's scroll to the 3D scene.
  const context = gsap.context(() => {
    motion.progress = 0;
    gsap.to(motion, {
      progress: 1,
      ease: 'none',
      scrollTrigger: {
        trigger: section,
        start: 'top top',
        end: () =>
          `+=${Math.max(1, section.offsetHeight - stage.offsetHeight)}`,
        scrub: 0.6,
        invalidateOnRefresh: true,
        // The menu story above pins later (after the intro) and inflates the
        // page with a spacer; refresh this trigger after every pin so its
        // start/end are measured against the final layout.
        refreshPriority: -1,
      },
    });
  }, section);
  ScrollTrigger.refresh();
  render();

  return {
    setActive(next) {
      if (disposed || next === active) return;
      active = next;
      render();
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      context.revert();
      root.unmount();
      useGLTF.clear(`${assetBase}grinder.glb`);
    },
  };
}
