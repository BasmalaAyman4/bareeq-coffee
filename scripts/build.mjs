import { createDocument } from './document.mjs';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire, builtinModules } from 'node:module';
import { createPublicKey } from 'node:crypto';
import esbuild from 'esbuild-wasm/lib/browser.js';
import { pathToFileURL } from 'node:url';
import { createBuildOutput } from './build-output.mjs';
const root = process.cwd();
const assetVersion =
  process.env.GITHUB_SHA?.slice(0, 12) || Date.now().toString(36);
const versionAssets = (html) =>
  html
    .replaceAll('/app.js"', `/app.js?v=${assetVersion}"`)
    .replaceAll('/style.css"', `/style.css?v=${assetVersion}"`)
    .replaceAll('/tailwind.css"', `/tailwind.css?v=${assetVersion}"`);
try {
  process.loadEnvFile('.env.local');
} catch {}
const offlinePublicKey = process.env.BAREEQ_LOCAL_OFFLINE_PUBLIC_JWK || '';
function validateOfflinePublicKey(value) {
  if (!value) return '';
  try {
    const jwk = JSON.parse(value);
    if (
      jwk.kty !== 'EC' ||
      jwk.crv !== 'P-256' ||
      'd' in jwk ||
      !/^[A-Za-z0-9_-]{43}$/.test(jwk.x ?? '') ||
      !/^[A-Za-z0-9_-]{43}$/.test(jwk.y ?? '')
    )
      throw new Error();
    const publicJwk = { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y };
    createPublicKey({ key: publicJwk, format: 'jwk' });
    return JSON.stringify(publicJwk);
  } catch {
    throw new Error(
      'BAREEQ_LOCAL_OFFLINE_PUBLIC_JWK must contain a public-only P-256 verification key.',
    );
  }
}
const publicConfig = {
  url:
    process.env.PUBLIC_SUPABASE_URL ||
    'https://vdoxjbftaegdjvjpspql.supabase.co',
  key:
    process.env.PUBLIC_SUPABASE_KEY ||
    'sb_publishable_gclaFmqO5H4XwackSK6SNw_FgdUq-zK',
  vapid: process.env.PUBLIC_VAPID_KEY || '',
  offlinePublicKey: validateOfflinePublicKey(offlinePublicKey),
  offlineHostedOrigin: process.env.BAREEQ_OFFLINE_HOSTED_ORIGIN || '',
  offlineHostedApiOrigin: process.env.BAREEQ_OFFLINE_HOSTED_API_ORIGIN || '',
};
globalThis.self = globalThis;
await esbuild.initialize({
  wasmModule: await WebAssembly.compile(
    fs.readFileSync(path.join(root, 'node_modules/esbuild-wasm/esbuild.wasm')),
  ),
  worker: false,
});
const extensions = [
  '',
  '.tsx',
  '.ts',
  '.js',
  '.mjs',
  '.json',
  '/index.tsx',
  '/index.ts',
  '/index.js',
];
const plugin = {
  name: 'local-files',
  setup(build) {
    build.onResolve({ filter: /.*/ }, (args) => {
      if (args.path.startsWith('node:') || builtinModules.includes(args.path))
        return { path: args.path, external: true };
      let p =
        args.kind === 'entry-point' ? path.resolve(root, args.path) : args.path;
      if (p.startsWith('@/')) p = path.join(root, 'src', p.slice(2));
      else if (!path.isAbsolute(p) && !p.startsWith('.')) {
        try {
          if (p === 'three') {
            return {
              path: path.join(root, 'node_modules/three/build/three.module.js'),
              namespace: 'local',
            };
          }
          p = createRequire(
            args.importer || path.join(root, 'package.json'),
          ).resolve(p);
        } catch {
          return { errors: [{ text: 'Cannot resolve ' + p }] };
        }
      } else if (!path.isAbsolute(p))
        p = path.resolve(args.importer ? path.dirname(args.importer) : root, p);
      for (const ext of extensions) {
        if (fs.existsSync(p + ext) && fs.statSync(p + ext).isFile())
          return { path: p + ext, namespace: 'local' };
      }
      return { errors: [{ text: 'Missing ' + p }] };
    });
    build.onLoad({ filter: /.*/, namespace: 'local' }, (args) => {
      const ext = path.extname(args.path).slice(1);
      return {
        contents: fs.readFileSync(args.path, 'utf8'),
        loader:
          ext === 'json'
            ? 'json'
            : ext === 'tsx'
              ? 'tsx'
              : ext === 'ts'
                ? 'ts'
                : 'jsx',
        resolveDir: path.dirname(args.path),
      };
    });
  },
};
// Build in an isolated directory; publish only once all output is complete.
const output = createBuildOutput(root);
const outputDirectory = output.directory;
const outputPath = (name) => path.join(outputDirectory, name);
function writeOutput(name, contents) {
  const target = outputPath(name);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}
try {
  const common = {
    bundle: true,
    write: false,
    plugins: [plugin],
    define: {
      'process.env.NODE_ENV': '"production"',
      __PUBLIC_CONFIG__: JSON.stringify(publicConfig),
      __ASSET_VERSION__: JSON.stringify(assetVersion),
    },
    jsx: 'automatic',
    logLevel: 'warning',
    minify: true,
  };
  const client = await esbuild.build({
    ...common,
    entryPoints: ['src/client.tsx'],
    platform: 'browser',
    format: 'esm',
  });
  writeOutput('app.js', client.outputFiles[0].contents);
  const server = await esbuild.build({
    ...common,
    entryPoints: ['src/server.tsx'],
    platform: 'node',
    format: 'cjs',
    external: ['node:*'],
  });
  writeOutput('render.cjs', server.outputFiles[0].contents);
  const { render, pageTitles } = await import(
    pathToFileURL(outputPath('render.cjs')).href
  );
  fs.cpSync('public', outputDirectory, { recursive: true });
  // Separate entry keeps Three.js and the 3D assets out of checkout/staff bundles.
  const ritual = await esbuild.build({
    ...common,
    entryPoints: ['src/ritual/main.tsx'],
    platform: 'browser',
    format: 'esm',
  });
  writeOutput('ritual/ritual.js', ritual.outputFiles[0].contents);
  // Lazy V60 grind scene: loaded on demand by the home page, never in app.js.
  const grind = await esbuild.build({
    ...common,
    entryPoints: ['src/ritual/v60-grind.tsx'],
    platform: 'browser',
    format: 'esm',
  });
  writeOutput('assets/ritual/v60-grind.js', grind.outputFiles[0].contents);
  writeOutput(
    'style.css',
    fs.readFileSync('src/styles/globals.css', 'utf8') +
      '\n' +
      fs.readFileSync('src/styles/v60-story.css', 'utf8'),
  );
  execFileSync(
    process.execPath,
    [
      path.join(root, 'node_modules', 'tailwindcss', 'lib', 'cli.js'),
      '-i',
      path.join(root, 'src', 'styles', 'tailwind.css'),
      '-o',
      outputPath('tailwind.css'),
      '--minify',
    ],
    { cwd: root, stdio: 'inherit' },
  );
  const products = JSON.parse(
    fs.readFileSync('src/data/products.json', 'utf8').replace(/^\uFEFF/, ''),
  );
  const routes = [
    ...Object.keys(pageTitles),
    ...products.map((p) => '/product/' + p.slug),
  ];
  for (const route of routes) {
    const product = products.find((p) => route === '/product/' + p.slug);
    const title = product ? product.name : pageTitles[route] || 'Bareeq';
    const html = createDocument(title, render(route), route);
    const dir = outputPath(route);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), versionAssets(html));
  }
  fs.writeFileSync(path.join(outputDirectory, '.nojekyll'), '');
  // The rendering module can already be absent if the build was interrupted
  // after prerendering. Its absence is harmless because it is never deployed.
  fs.rmSync(outputPath('render.cjs'), { force: true });
  fs.writeFileSync(
    outputPath('404.html'),
    versionAssets(createDocument('Page not found', render('/404'), '/404')),
  );
  // GitHub Pages can serve the custom 404 document for a deep staff URL before
  // looking up a nested index file. Keep a deterministic fallback for those
  // three protected entrypoints.
  const staffFallback = `<script>(function(){var p=location.pathname.replace(/\\/$/,'');var m={'/bareeq-coffee/dashboard':'/bareeq-coffee/dashboard/index.html','/dashboard':'/bareeq-coffee/dashboard/index.html','/bareeq-coffee/founder':'/bareeq-coffee/founder/index.html','/founder':'/bareeq-coffee/founder/index.html','/bareeq-coffee/cashier':'/bareeq-coffee/cashier/index.html','/cashier':'/bareeq-coffee/cashier/index.html'};if(m[p]&&location.pathname!==m[p])location.replace(m[p]);var h=location.hash.replace(/^#/,'');if(m[h])location.replace(m[h]);})();</script>`;
  fs.writeFileSync(
    outputPath('404.html'),
    fs
      .readFileSync(outputPath('404.html'), 'utf8')
      .replace(
        '</head>',
        staffFallback +
          (process.env.DEPLOY_TARGET === 'github-pages'
            ? `<script>(function(){var m=location.pathname.match(/^(.*)\\/track-order\\/([a-f0-9]{64})\\/?$/);if(m)location.replace(m[1]+'/track-order/#'+m[2]);})();</script>`
            : '') +
          '</head>',
      ),
  );
  // GitHub Pages project sites are served below /bareeq-coffee. Rewrite
  // document and manifest asset URLs for that deployment target.
  if (process.env.DEPLOY_TARGET === 'github-pages') {
    const walk = (directory) => {
      for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
        const file = path.join(directory, entry.name);
        if (entry.isDirectory()) walk(file);
        else if (/\.(html|js|css|webmanifest)$/.test(entry.name)) {
          let source = fs.readFileSync(file, 'utf8');
          if (entry.name.endsWith('.html')) {
            source = source
              .replaceAll('href="/', 'href="/bareeq-coffee/')
              .replaceAll('src="/', 'src="/bareeq-coffee/')
              .replaceAll('"/founder"', '"/bareeq-coffee/founder"')
              .replaceAll('"/dashboard"', '"/bareeq-coffee/dashboard"')
              .replaceAll('"/cashier"', '"/bareeq-coffee/cashier"');
          } else if (entry.name.endsWith('.webmanifest')) {
            source = source
              .replaceAll(
                '"id": "/track-order/"',
                '"id": "/bareeq-coffee/track-order/"',
              )
              .replaceAll(
                '"start_url":"/founder"',
                '"start_url":"/bareeq-coffee/founder/"',
              )
              .replaceAll(
                '"start_url": "/founder"',
                '"start_url": "/bareeq-coffee/founder/"',
              )
              .replaceAll('"id":"/founder"', '"id":"/bareeq-coffee/founder"')
              .replaceAll('"id": "/founder"', '"id": "/bareeq-coffee/founder"');
          }
          source = source
            .replaceAll('url(/assets/', 'url(/bareeq-coffee/assets/')
            .replaceAll("'/assets/", "'/bareeq-coffee/assets/")
            .replaceAll('"/assets/', '"/bareeq-coffee/assets/')
            .replace(/(?<!bareeq-coffee)\/assets\//g, '/bareeq-coffee/assets/')
            .replaceAll('"scope":"/"', '"scope":"/bareeq-coffee/"')
            .replaceAll('"scope": "/"', '"scope": "/bareeq-coffee/"');
          fs.writeFileSync(file, source);
        }
      }
    };
    walk(outputDirectory);
  }
  const workerPath = outputPath('sw.js');
  fs.writeFileSync(
    workerPath,
    fs
      .readFileSync(workerPath, 'utf8')
      .replace('__CASHIER_SHELL_VERSION__', assetVersion),
  );
  await output.publish();
  console.log('Built ' + routes.length + ' prerendered pages.');
} finally {
  output.cleanup();
}
