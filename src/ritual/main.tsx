import {
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
  Component,
  type ReactNode,
} from 'react';
import { createRoot } from 'react-dom/client';
import { Canvas, useFrame } from '@react-three/fiber';
import { Environment } from '@react-three/drei/core/Environment.js';
import { ContactShadows } from '@react-three/drei/core/ContactShadows.js';
import { useGLTF } from '@react-three/drei/core/Gltf.js';
import * as THREE from 'three';
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

gsap.registerPlugin(ScrollTrigger);
const asset = (name: string) => `../assets/ritual/${name}`;
const random = (i: number) => {
  const n = Math.sin(i * 127.1 + 74.7) * 43758.54;
  return n - Math.floor(n);
};
const motion = { progress: 0 };

function beanGeometry() {
  const geometry = new THREE.SphereGeometry(1, 24, 16);
  const p = geometry.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i),
      y = p.getY(i),
      z = p.getZ(i);
    const seam = Math.exp(-Math.pow(x / 0.12, 2)) * Math.max(0, z) * 0.22;
    p.setXYZ(i, x * 0.065, y * 0.095, (z * 0.55 - seam) * 0.09);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function Beans({ mobile }: { mobile: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const geometry = useMemo(beanGeometry, []);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const count = mobile ? 75 : 140;
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    const time = clock.elapsedTime;
    for (let i = 0; i < count; i++) {
      const falling = i < 25;
      const radius = Math.sqrt(random(i + 3)) * (i < 25 ? 0.18 : 0.23);
      const angle = i * 2.399;
      dummy.position.set(
        Math.cos(angle) * radius,
        falling
          ? 3.05 + (1 - ((time * 0.36 + random(i)) % 1)) * 2.4
          : 2.9 + random(i + 44) * 0.28,
        Math.sin(angle) * radius,
      );
      dummy.rotation.set(i * 0.7 + (falling ? time : 0), i * 1.2, i);
      dummy.scale.setScalar(0.85 + random(i + 20) * 0.35);
      dummy.updateMatrix();
      mesh.current.setMatrixAt(i, dummy.matrix);
    }
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <instancedMesh ref={mesh} args={[geometry, undefined, count]} castShadow>
      <meshStandardMaterial color="#422315" roughness={0.44} metalness={0.02} />
    </instancedMesh>
  );
}

function Grounds({ mobile }: { mobile: boolean }) {
  const mesh = useRef<THREE.InstancedMesh>(null);
  const dummy = useMemo(() => new THREE.Object3D(), []);
  const count = mobile ? 160 : 360;
  useFrame(({ clock }) => {
    if (!mesh.current) return;
    for (let i = 0; i < count; i++) {
      const t = (clock.elapsedTime * 1.3 + random(i)) % 1;
      dummy.position.set(
        (random(i + 300) - 0.5) * (0.1 + t * 0.28),
        1.24 - t * t * 0.5,
        0.65 + random(i + 600) * 0.04,
      );
      dummy.rotation.set(i, clock.elapsedTime + i, i * 2);
      dummy.scale.setScalar(0.004 + random(i + 120) * 0.008);
      dummy.updateMatrix();
      mesh.current.setMatrixAt(i, dummy.matrix);
    }
    mesh.current.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={mesh} args={[undefined, undefined, count]}>
      <icosahedronGeometry args={[1, 0]} />
      <meshStandardMaterial color="#75411c" roughness={0.95} />
    </instancedMesh>
  );
}

function Grinder({ mobile }: { mobile: boolean }) {
  const { scene } = useGLTF(asset('grinder.glb'));
  const model = useMemo(() => {
    const clone = scene.clone(true);
    clone.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = true;
      object.receiveShadow = true;
      if (/Hopper_lid|Coffee_beans|Mains_/i.test(object.name))
        object.visible = false;
      const materials = Array.isArray(object.material)
        ? object.material
        : [object.material];
      object.material = materials.map((source) => {
        const material = source.clone() as THREE.MeshStandardMaterial;
        if (/Smoked clear|Clear grounds/i.test(material.name)) {
          return new THREE.MeshPhysicalMaterial({
            color: '#e6dfd2',
            metalness: 0,
            roughness: 0.015,
            transmission: 0.98,
            thickness: 0.002,
            ior: 1.48,
            transparent: true,
            opacity: 1,
            side: THREE.FrontSide,
            envMapIntensity: 1.1,
          });
        }
        material.envMapIntensity = 0.6;
        if (/Textured black/i.test(material.name))
          material.color.set('#24201b');
        return material;
      });
      if (object.material.length === 1) object.material = object.material[0];
    });
    return clone;
  }, [scene, mobile]);
  const group = useRef<THREE.Group>(null);
  useFrame(({ pointer }) => {
    if (group.current)
      group.current.rotation.y = THREE.MathUtils.lerp(
        group.current.rotation.y,
        -0.25 + pointer.x * 0.08 + motion.progress * 0.15,
        0.035,
      );
  });
  return (
    <group ref={group} rotation={[0, -0.25, 0]}>
      <primitive object={model} scale={10} />
      <Beans mobile={mobile} />
      <Grounds mobile={mobile} />
    </group>
  );
}

function Scene({ mobile }: { mobile: boolean }) {
  return (
    <>
      <color attach="background" args={['#d8c3a9']} />
      <fog attach="fog" args={['#d8c3a9', 14, 28]} />
      <ambientLight intensity={0.2} />
      <directionalLight
        position={[-3, 7, 5]}
        intensity={3}
        color="#fff2dd"
        castShadow
        shadow-mapSize={[1024, 1024]}
        shadow-bias={-0.0002}
      />
      <directionalLight position={[4, 4, -3]} intensity={2} color="#fff8ed" />
      <Environment files={asset('studio.hdr')} environmentIntensity={0.65} />
      <Grinder mobile={mobile} />
      <mesh
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, -0.015, 0]}
        receiveShadow
      >
        <planeGeometry args={[100, 100]} />
        <meshStandardMaterial color="#c9af8e" roughness={0.95} />
      </mesh>
      <ContactShadows
        position={[0, -0.005, 0]}
        opacity={0.55}
        scale={10}
        blur={2.5}
        far={5}
        resolution={mobile ? 256 : 512}
        frames={1}
      />
    </>
  );
}

class SceneBoundary extends Component<
  { children: ReactNode },
  { error: boolean }
> {
  state = { error: false };
  static getDerivedStateFromError() {
    return { error: true };
  }
  render() {
    return this.state.error ? (
      <div className="ritual-loading">
        تعذّر تشغيل المشهد ثلاثي الأبعاد. يمكنك متابعة تصفح{' '}
        <a href="../menu">المنيو</a>.
      </div>
    ) : (
      this.props.children
    );
  }
}

function App() {
  const [arabic, setArabic] = useState(true);
  const [mobile, setMobile] = useState(false);
  const [paused, setPaused] = useState(false);
  const root = useRef<HTMLElement>(null);
  useEffect(() => {
    const media = matchMedia('(max-width: 700px)');
    const sync = () => setMobile(media.matches);
    sync();
    media.addEventListener('change', sync);
    const reduced = matchMedia('(prefers-reduced-motion: reduce)');
    setPaused(reduced.matches);
    const visibility = () => setPaused(document.hidden || reduced.matches);
    document.addEventListener('visibilitychange', visibility);
    const context = gsap.context(() => {
      gsap.to(motion, {
        progress: 1,
        ease: 'none',
        scrollTrigger: {
          trigger: root.current,
          start: 'top top',
          end: 'bottom bottom',
          scrub: 0.8,
        },
      });
    }, root);
    return () => {
      context.revert();
      media.removeEventListener('change', sync);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, []);
  return (
    <main ref={root} className="ritual" dir={arabic ? 'rtl' : 'ltr'}>
      <header>
        <a href="../" className="ritual-brand">
          bareeq
        </a>
        <span>{arabic ? 'حكاية فنجان' : 'THE COFFEE RITUAL'}</span>
        <button onClick={() => setArabic(!arabic)}>
          {arabic ? 'EN' : 'عربي'}
        </button>
      </header>
      <div className="ritual-stage">
        <SceneBoundary>
          <Suspense
            fallback={
              <div className="ritual-loading">
                {arabic ? 'نجهّز تفاصيل الحكاية…' : 'Preparing the ritual…'}
              </div>
            }
          >
            <Canvas
              shadows
              dpr={[1, mobile ? 1.25 : 1.75]}
              frameloop={paused ? 'demand' : 'always'}
              camera={{
                position: [mobile ? 3.1 : 3, 3.7, 7.8],
                fov: mobile ? 39 : 33,
              }}
              onCreated={({ camera, gl }) => {
                camera.lookAt(0, 2.15, 0);
                gl.toneMapping = THREE.ACESFilmicToneMapping;
                gl.toneMappingExposure = 1;
              }}
            >
              <Scene mobile={mobile} />
            </Canvas>
          </Suspense>
        </SceneBoundary>
      </div>
      <div className="ritual-copy">
        <p>01 / {arabic ? 'الطحن' : 'GRIND'}</p>
        <h1>
          {arabic ? (
            <>
              من الحبة،
              <br />
              تبدأ الحكاية.
            </>
          ) : (
            <>
              A beautiful cup.
              <br />
              From the start.
            </>
          )}
        </h1>
        <p>
          {arabic
            ? 'رائحة البن الطازج. تفاصيل تستحق التمهّل. ولحظة بريق تبدأ هنا.'
            : 'Freshly ground coffee. A little care in every detail. Your Bareeq moment starts here.'}
        </p>
        <a href="../menu">
          {arabic ? 'اكتشف قهوة بريق ↗' : 'Discover Bareeq coffee ↗'}
        </a>
      </div>
      <footer>
        <span>
          {arabic
            ? 'دراسة مشهد الطحن · معاينة محلية'
            : 'GRIND SCENE · LOCAL STUDY'}
        </span>
        <button onClick={() => setPaused(!paused)}>
          {paused
            ? arabic
              ? 'تشغيل الحركة'
              : 'Play motion'
            : arabic
              ? 'إيقاف الحركة'
              : 'Pause motion'}
        </button>
        <a href="../assets/ritual/ATTRIBUTION.md">
          {arabic ? 'مصادر الأصول' : 'Asset credits'}
        </a>
      </footer>
    </main>
  );
}
createRoot(document.getElementById('ritual-root')!).render(<App />);
