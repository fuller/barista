import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, readdir, rm, symlink} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';

test('the Worker serves content-fingerprinted browser assets with immutable caching', async (t) => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const cwd = await mkdtemp(join(tmpdir(), 'barista-assets-'));
  t.after(() => rm(cwd, {recursive: true, force: true}));
  for (const name of ['index.html', 'node_modules', 'package.json', 'src', 'public']) {
    await symlink(join(root, name), join(cwd, name));
  }
  execFileSync(process.execPath, [join(root, 'scripts/build.mjs')], {cwd});
  const {default: worker} = await import(pathToFileURL(join(cwd, 'dist/server/index.js')));
  const request = (path, method = 'GET') => worker.fetch(new Request('https://barista.test' + path, {method}), {});
  const page = await request('/');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  const html = await page.text();
  const files=await readdir(join(cwd,'dist/client/assets'));
  const scene=files.find(name=>/^drink-scene-[a-f0-9]{16}\.js$/.test(name));
  assert.ok(scene);
  assert.equal(html.includes(scene),false);
  const sceneResponse=await request('/assets/'+scene);
  assert.equal(sceneResponse.headers.get('cache-control'),'public, max-age=31536000, immutable');
  const sceneBody=await sceneResponse.text();
  const models=files.filter(name=>name.endsWith('.glb'));
  assert.equal(models.length,2);
  for(const name of models){
    assert.ok(sceneBody.includes('/assets/'+name));
    const response=await request('/assets/'+name);
    assert.equal(response.headers.get('content-type'),'model/gltf-binary');
    const bytes=Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.subarray(0,4).toString(),'glTF');
    assert.deepEqual(bytes,await readFile(join(cwd,'dist/client/assets',name)));
    assert.equal((await request('/assets/'+name,'HEAD')).headers.get('cache-control'),'public, max-age=31536000, immutable');
  }

  for (const [pattern, type] of [
    [/src="(\/assets\/app-([a-f0-9]{16})\.js)"/, 'text/javascript; charset=utf-8'],
    [/href="(\/assets\/app-([a-f0-9]{16})\.css)"/, 'text/css; charset=utf-8'],
  ]) {
    const match = html.match(pattern);
    assert.ok(match, `Missing fingerprinted asset URL for ${type}`);
    const [, path, fingerprint] = match;
    const asset = await request(path);
    assert.equal(asset.status, 200);
    assert.equal(asset.headers.get('cache-control'), 'public, max-age=31536000, immutable');
    assert.equal(asset.headers.get('content-type'), type);
    for (const name of ['x-content-type-options', 'referrer-policy', 'permissions-policy', 'content-security-policy']) {
      assert.ok(page.headers.has(name));
      assert.equal(asset.headers.get(name), page.headers.get(name));
    }
    const body = Buffer.from(await asset.arrayBuffer());
    assert.deepEqual(body, await readFile(join(cwd, 'dist/client', path)));
    assert.equal(fingerprint, createHash('sha256').update(body).digest('hex').slice(0, 16));

    const head = await request(path, 'HEAD');
    assert.equal(head.status, 200);
    assert.deepEqual([...head.headers], [...asset.headers]);
    assert.equal(await head.text(), '');
    assert.equal((await request(path, 'POST')).status, 405);
  }

  for (const path of ['/assets/app.js', '/assets/app.css', '/assets/missing.js', '/__proto__']) {
    assert.equal((await request(path)).status, 404);
  }
  assert.equal(await (await request('/', 'HEAD')).text(), '');
  assert.equal((await request('/', 'POST')).status, 405);
});
