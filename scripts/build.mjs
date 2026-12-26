import {createHash} from 'node:crypto';
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {basename, extname} from 'node:path';
import {build} from 'esbuild';
import {validateMenuDirectory} from '../src/catalog/menu-directory.mjs';

const readCatalogData = async filename => JSON.parse(await readFile(`src/catalog/data/${filename}`, 'utf8'));
const [directory, recipes, demoPrices] = await Promise.all([
  readCatalogData('starbucks-menu-directory.json').then(validateMenuDirectory),
  readCatalogData('menu-recipes.json'),
  readCatalogData('demo-price-book.json'),
]);
for (const [filename, version] of [
  ['menu-recipes.json', recipes?.directoryVersion],
  ['demo-price-book.json', demoPrices?.menuVersion],
]) {
  if (version !== directory.version) throw new Error(`${filename} must match directory version ${directory.version}`);
}

await rm('dist', {recursive: true, force: true});
await mkdir('dist/client/assets', {recursive: true});
await mkdir('dist/server', {recursive: true});

const {outputFiles} = await build({
  entryPoints: ['src/ui/main.tsx'],
  bundle: true,
  format: 'esm',
  target: 'es2022',
  outfile: 'dist/client/assets/app.js',
  write: false,
  minify: true,
  define: {'process.env.NODE_ENV': '"production"'},
});

const types = {
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};
const assets = {};
const urls = {};
for (const file of outputFiles) {
  const extension = extname(file.path);
  const fingerprint = createHash('sha256').update(file.contents).digest('hex').slice(0, 16);
  const url = `/assets/${basename(file.path, extension)}-${fingerprint}${extension}`;
  urls[extension] = url;
  assets[url] = {body: file.text, type: types[extension]};
  await writeFile(`dist/client${url}`, file.contents);
}

const processorPath = '/assets/voice-processor.js';
const processor = await readFile('src/adapters/voice-processor.js','utf8');
assets[processorPath] = {body: processor, type: types['.js']};
await writeFile('dist/client' + processorPath, processor);

const template = await readFile('index.html', 'utf8');
const html = template
  .replace('/src/ui/main.tsx', urls['.js'])
  .replace('</head>', `<link rel="stylesheet" href="${urls['.css']}"/></head>`);
await writeFile('dist/client/index.html', html);
assets['/'] = {body: html, type: 'text/html; charset=utf-8'};

const generated = `
import {handleApi} from './src/server/api.mjs';
const assets = ${JSON.stringify(assets)};

export default {
  async fetch(request, env) {
    const api = await handleApi(request, env);
    if (api) return api;
    const path = new URL(request.url).pathname;
    if (!Object.hasOwn(assets, path)) return new Response('Not found', {status: 404});
    if (!['GET', 'HEAD'].includes(request.method)) {
      return new Response('Method not allowed', {status: 405});
    }
    const asset = assets[path];
    return new Response(request.method === 'HEAD' ? null : asset.body, {
      headers: {
        'Content-Type': asset.type,
        'Cache-Control': path === '/' || path === '${processorPath}' ? 'no-cache' : 'public, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
        'Referrer-Policy': 'same-origin',
        'Permissions-Policy': 'microphone=(self)',
        'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://cloudassets.starbucks.com; connect-src 'self'; frame-ancestors 'self'; base-uri 'self'; form-action 'self'",
      },
    });
  },
};
`;

await build({
  stdin: {contents: generated, resolveDir: process.cwd(), sourcefile: 'worker.generated.mjs'},
  bundle: true,
  format: 'esm',
  platform: 'browser',
  target: 'es2022',
  outfile: 'dist/server/index.js',
  minify: true,
});
console.log('Built React UI + portable Worker at dist/server/index.js');
