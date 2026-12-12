// Isolated development preview backed by real in-memory PostgreSQL (PGlite).
// No production URLs, API keys, authentication bypasses or deployment output.
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import esbuild from 'esbuild-wasm/lib/browser.js';
import {
  inventoryDatabase,
  ids,
} from '../tests/helpers/inventory-database.mjs';
const root = process.cwd(),
  output = path.join(root, 'work', 'inventory-preview');
fs.mkdirSync(output, { recursive: true });
// Preview must not depend on dist while the development watcher rebuilds it.
execFileSync(
  process.execPath,
  [
    path.join(root, 'node_modules', 'tailwindcss', 'lib', 'cli.js'),
    '-i',
    path.join(root, 'src', 'styles', 'tailwind.css'),
    '-o',
    path.join(output, 'tailwind.css'),
    '--minify',
  ],
  { cwd: root, stdio: 'inherit' },
);
globalThis.self = globalThis;
await esbuild.initialize({
  wasmModule: await WebAssembly.compile(
    fs.readFileSync('node_modules/esbuild-wasm/esbuild.wasm'),
  ),
  worker: false,
});
const bundle = await esbuild.build({
  entryPoints: ['tests/previews/inventory-entry.tsx'],
  bundle: true,
  write: false,
  platform: 'browser',
  format: 'esm',
  jsx: 'automatic',
  minify: true,
  define: { 'process.env.NODE_ENV': '"production"' },
  plugins: [
    {
      name: 'isolated-preview',
      setup(build) {
        build.onResolve({ filter: /.*/ }, (args) => {
          let p = args.path;
          if (p === '@/lib/supabase')
            p = path.join(root, 'tests/previews/local-supabase.ts');
          else if (p.startsWith('@/')) p = path.join(root, 'src', p.slice(2));
          else if (args.kind === 'entry-point') p = path.resolve(root, p);
          else if (!path.isAbsolute(p) && !p.startsWith('.'))
            p = createRequire(
              args.importer || path.join(root, 'package.json'),
            ).resolve(p);
          else if (!path.isAbsolute(p))
            p = path.resolve(path.dirname(args.importer), p);
          for (const ext of ['', '.ts', '.tsx', '.js', '.json', '/index.js'])
            if (fs.existsSync(p + ext) && fs.statSync(p + ext).isFile())
              return { path: p + ext, namespace: 'preview' };
          throw Error('Cannot resolve preview module: ' + p);
        });
        build.onLoad({ filter: /.*/, namespace: 'preview' }, (args) => ({
          contents: fs.readFileSync(args.path, 'utf8'),
          loader: args.path.endsWith('.tsx')
            ? 'tsx'
            : args.path.endsWith('.ts')
              ? 'ts'
              : args.path.endsWith('.json')
                ? 'json'
                : 'jsx',
          resolveDir: path.dirname(args.path),
        }));
      },
    },
  ],
});
fs.writeFileSync(path.join(output, 'app.js'), bundle.outputFiles[0].contents);
const { db, org, command, asUser } = await inventoryDatabase();
const vendor = await command('vendor.save', {
  name: 'مورد التجربة · Test supplier',
  contact: 'Local fixture',
  phone: '01000000000',
  payment_terms: 'Test data only',
});
for (const [
  sku,
  name,
  name_ar,
  base_unit,
  quantity,
  unit_cost_minor,
  threshold,
  unit,
] of [
  ['BEAN-01', 'Coffee beans', 'حبوب القهوة', 'g', '12000', '85', '3000', 'kg'],
  ['MILK-01', 'Whole milk', 'حليب كامل الدسم', 'ml', '1800', '4', '2000', 'l'],
  [
    'CUP-12',
    '12 oz cups',
    'أكواب ١٢ أونصة',
    'piece',
    '500',
    '120',
    '100',
    'piece',
  ],
  ['MATCHA', 'Matcha powder', 'بودرة الماتشا', 'g', '0', '30', '500', 'g'],
]) {
  const item = await command('item.save', {
    sku,
    name,
    name_ar,
    base_unit,
    minimum_quantity: threshold,
  });
  await command('vendor_item.save', {
    vendor_id: vendor.id,
    item_id: item.id,
    purchase_label: base_unit === 'piece' ? 'كرتونة / carton' : unit,
    unit_id: unit,
    pack_size: base_unit === 'piece' ? '500' : '1',
    quoted_cost_minor:
      base_unit === 'piece'
        ? '60000'
        : unit === 'kg'
          ? '85000'
          : unit === 'l'
            ? '4000'
            : '30',
  });
  if (quantity !== '0')
    await command('opening', {
      branch_id: ids.branch,
      item_id: item.id,
      quantity,
      unit_cost_minor,
      reason: 'Local preview opening stock — not real stock',
    });
}
const port = Number(process.env.INVENTORY_PREVIEW_PORT || 5182);
if (!Number.isInteger(port) || port < 1024 || port > 65535)
  throw Error('Invalid preview port');
const origin = `http://127.0.0.1:${port}`;
const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Bareeq inventory — isolated preview</title><link rel="stylesheet" href="/style.css"><link rel="stylesheet" href="/tailwind.css"><style>.preview-header{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px;background:var(--wine);color:var(--ivory);flex-wrap:wrap}.preview-header strong{font-size:28px}.preview-header span{font-size:12px}</style><div id="root"></div><script type="module" src="/app.js"></script></html>`;
let queue = Promise.resolve();
const server = http.createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method === 'POST' && req.url === '/rpc') {
    if (req.headers.origin !== origin) {
      res.writeHead(403);
      res.end();
      return;
    }
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 100000) {
        res.writeHead(413);
        res.end();
        return;
      }
    }
    const run = async () => {
      try {
        const { name, args = {} } = JSON.parse(body);
        let result;
        if (name === 'inventory_context')
          result = await asUser(ids.owner, () =>
            db.query('select public.inventory_context() data'),
          );
        else if (name === 'inventory_read')
          result = await asUser(ids.owner, () =>
            db.query(
              'select public.inventory_read($1,$2,$3,$4,$5,$6,$7) data',
              [
                args.p_org,
                args.p_branch,
                args.p_view,
                args.p_page ?? 1,
                args.p_search ?? '',
                args.p_id ?? null,
                args.p_filter ?? '',
              ],
            ),
          );
        else if (name === 'inventory_command')
          result = await asUser(ids.owner, () =>
            db.query('select public.inventory_command($1,$2,$3,$4) data', [
              args.p_org,
              args.p_action,
              args.p_key,
              JSON.stringify(args.p),
            ]),
          );
        else throw Error('Unsupported preview function');
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: result.rows[0].data, error: null }));
      } catch (e) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ data: null, error: { message: e.message } }));
      }
    };
    queue = queue.then(run, run);
    await queue;
    return;
  }
  const routes = {
    '/': () => html,
    '/app.js': () => fs.readFileSync(path.join(output, 'app.js')),
    '/style.css': () => fs.readFileSync('src/styles/globals.css'),
    '/tailwind.css': () => fs.readFileSync(path.join(output, 'tailwind.css')),
  };
  if (req.method !== 'GET' || !routes[req.url]) {
    res.writeHead(404);
    res.end();
    return;
  }
  res.setHeader(
    'Content-Type',
    req.url.endsWith('.js')
      ? 'text/javascript'
      : req.url.endsWith('.css')
        ? 'text/css'
        : 'text/html',
  );
  res.end(routes[req.url]());
});
server.listen(port, '127.0.0.1', () =>
  console.log(
    `Isolated inventory preview: ${origin} (in-memory test data only; organization ${org})`,
  ),
);
