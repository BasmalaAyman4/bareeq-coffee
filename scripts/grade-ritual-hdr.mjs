/**
 * White-balances the Poly Haven "Wooden Studio 04" HDR for Bareeq.
 *
 * The original is a daylight-balanced studio (blue ≈ 1.3× the mean, red ≈
 * 0.77×), which turns every reflective surface slate blue next to Bareeq's
 * cream and maroon. This neutralises the cast, then adds a gentle warm tilt,
 * exactly like a photographer would balance a set for tungsten-ish light.
 *
 *   node scripts/grade-ritual-hdr.mjs
 *
 * Input : public/assets/ritual/studio.hdr        (original, CC0)
 * Output: public/assets/ritual/studio-warm.hdr   (graded copy used by the site)
 */
import fs from 'node:fs';

const INPUT = 'public/assets/ritual/studio.hdr';
const OUTPUT = 'public/assets/ritual/studio-warm.hdr';

// 1) cancel the measured daylight cast  2) warm tilt toward the brand palette
const NEUTRALISE = [0.92 / 0.77, 1, 0.92 / 1.32];
const WARM = [1.06, 1, 0.88];
const GAIN = NEUTRALISE.map((v, i) => v * WARM[i]);

const file = fs.readFileSync(INPUT);
const headerEnd = file.indexOf('\n\n') + 2;
const resolutionEnd = file.indexOf('\n', headerEnd);
const header = file.subarray(0, headerEnd).toString('latin1');
const [, hStr, , wStr] = file
  .subarray(headerEnd, resolutionEnd)
  .toString('latin1')
  .split(' ');
const height = Number(hStr);
const width = Number(wStr);

// ── decode (new-style RLE) ────────────────────────────────────────────────
const rgbe = new Uint8Array(width * height * 4);
let p = resolutionEnd + 1;
for (let y = 0; y < height; y++) {
  if (file[p] !== 2 || file[p + 1] !== 2) throw new Error('Unsupported HDR');
  p += 4;
  for (let c = 0; c < 4; c++) {
    let x = 0;
    while (x < width) {
      let n = file[p++];
      if (n > 128) {
        n -= 128;
        const value = file[p++];
        for (let k = 0; k < n; k++) rgbe[(y * width + x + k) * 4 + c] = value;
      } else {
        for (let k = 0; k < n; k++)
          rgbe[(y * width + x + k) * 4 + c] = file[p + k];
        p += n;
      }
      x += n;
    }
  }
}

// ── grade in linear float ─────────────────────────────────────────────────
for (let i = 0; i < width * height; i++) {
  const e = rgbe[i * 4 + 3];
  if (e === 0) continue;
  const scale = Math.pow(2, e - 136);
  const rgb = [0, 1, 2].map((c) => rgbe[i * 4 + c] * scale * GAIN[c]);
  const max = Math.max(...rgb);
  if (max < 1e-32) {
    rgbe.fill(0, i * 4, i * 4 + 4);
    continue;
  }
  const exponent = Math.ceil(Math.log2(max));
  const mantissa = 256 / Math.pow(2, exponent);
  rgbe[i * 4] = Math.min(255, Math.round(rgb[0] * mantissa));
  rgbe[i * 4 + 1] = Math.min(255, Math.round(rgb[1] * mantissa));
  rgbe[i * 4 + 2] = Math.min(255, Math.round(rgb[2] * mantissa));
  rgbe[i * 4 + 3] = exponent + 128;
}

// ── encode (new-style RLE) ────────────────────────────────────────────────
const chunks = [Buffer.from(header + `-Y ${height} +X ${width}\n`, 'latin1')];
for (let y = 0; y < height; y++) {
  const line = [2, 2, width >> 8, width & 255];
  for (let c = 0; c < 4; c++) {
    const row = new Uint8Array(width);
    for (let x = 0; x < width; x++) row[x] = rgbe[(y * width + x) * 4 + c];
    let x = 0;
    while (x < width) {
      let run = 1;
      while (x + run < width && row[x + run] === row[x] && run < 127) run++;
      if (run >= 4) {
        line.push(128 + run, row[x]);
        x += run;
      } else {
        let end = x;
        while (
          end < width &&
          end - x < 128 &&
          !(
            end + 3 < width &&
            row[end] === row[end + 1] &&
            row[end] === row[end + 2] &&
            row[end] === row[end + 3]
          )
        )
          end++;
        if (end === x) end = x + 1;
        line.push(end - x, ...row.subarray(x, end));
        x = end;
      }
    }
  }
  chunks.push(Buffer.from(line));
}
fs.writeFileSync(OUTPUT, Buffer.concat(chunks));
console.log(
  `Graded ${INPUT} → ${OUTPUT} (gain ${GAIN.map((v) => v.toFixed(2)).join(', ')}), ${fs.statSync(OUTPUT).size} bytes`,
);
