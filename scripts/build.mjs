import {createHash} from 'node:crypto';
import {mkdir, readFile, rm, writeFile} from 'node:fs/promises';
import {basename, extname} from 'node:path';
import {build} from 'esbuild';

await rm('dist', {recursive: true, force: true});
await mkdir('dist/client/assets', {recursive: true});
await mkdir('dist/server', {recursive: true});

const assets = {};
async function addAsset(name,contents,type,binary=false){
 const bytes=Buffer.from(contents);
 const hash=createHash('sha256').update(bytes).digest('hex').slice(0,16);
 const extension=extname(name),url=`/assets/${basename(name,extension)}-${hash}${extension}`;
 assets[url]={body:binary?bytes.toString('base64'):bytes.toString('utf8'),type,...(binary?{encoding:'base64'}:{})};
 await writeFile(`dist/client${url}`,bytes);
 return url;
}
const hot=await addAsset('cup-hot.glb',await readFile('public/assets/drinks/cup-hot.glb'),'model/gltf-binary',true);
const iced=await addAsset('cup-iced.glb',await readFile('public/assets/drinks/cup-iced.glb'),'model/gltf-binary',true);
const scene=await build({entryPoints:['src/ui/drink-scene.ts'],bundle:true,format:'esm',target:'es2022',outfile:'drink-scene.js',write:false,minify:true,define:{__DRINK_HOT_URL__:JSON.stringify(hot),__DRINK_ICED_URL__:JSON.stringify(iced)}});
const sceneUrl=await addAsset('drink-scene.js',scene.outputFiles[0].contents,'text/javascript; charset=utf-8');
const {outputFiles}=await build({entryPoints:['src/ui/main.tsx'],bundle:true,format:'esm',target:'es2022',outfile:'dist/client/assets/app.js',write:false,minify:true,external:['/assets/*'],define:{'process.env.NODE_ENV':'"production"',__DRINK_SCENE_URL__:JSON.stringify(sceneUrl)}});
const types={'.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'},urls={};
for(const file of outputFiles){const extension=extname(file.path);urls[extension]=await addAsset(basename(file.path),file.contents,types[extension]);}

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
    const body=asset.encoding==='base64'?Uint8Array.from(atob(asset.body),char=>char.charCodeAt(0)):asset.body;
    return new Response(request.method === 'HEAD' ? null : body, {
      headers: {
        'Content-Type': asset.type,
        'Cache-Control': path === '/' ? 'no-cache' : 'public, max-age=31536000, immutable',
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
