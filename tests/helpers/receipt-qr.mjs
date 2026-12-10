import fs from 'node:fs';
import ts from 'typescript';
import QRCode from 'qrcode';
import sharp from 'sharp';
import jsQR from 'jsqr';

const display = {};
const receipt = {};
function compile(path) {
  return ts.transpileModule(fs.readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
    },
  }).outputText;
}
new Function('exports', compile('src/lib/number-format.ts'))(display);
new Function('exports', 'require', compile('src/features/counter/receipt.ts'))(
  receipt,
  (name) => {
    if (name === '@/lib/number-format') return display;
    if (name === '@/data/site.json') {
      return {
        default: JSON.parse(fs.readFileSync('src/data/site.json', 'utf8')),
      };
    }
    throw new Error(name);
  },
);

export async function decodeReceiptQr(order, tracking) {
  const html = await receipt.renderCounterReceipt(
    order,
    'logo.png',
    false,
    tracking,
    QRCode.toDataURL,
  );
  const png = html.match(
    /<img class="qr"[^>]*src="data:image\/png;base64,([^"]+)"/,
  )?.[1];
  if (!png) throw new Error('Receipt did not contain a QR image');
  const { data, info } = await sharp(Buffer.from(png, 'base64'))
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const decoded = jsQR(new Uint8ClampedArray(data), info.width, info.height);
  if (!decoded) throw new Error('Receipt QR could not be decoded');
  return decoded.data;
}
