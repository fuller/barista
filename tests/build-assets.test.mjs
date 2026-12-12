import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile, rm, symlink, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {test} from 'node:test';
import {fileURLToPath, pathToFileURL} from 'node:url';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import recipes from '../src/catalog/data/menu-recipes.json' with {type:'json'};
import book from '../src/catalog/data/demo-price-book.json' with {type:'json'};

for (const mismatch of ['menu-recipes.json', 'demo-price-book.json']) {
  test(`build rejects ${mismatch} from another menu version before removing dist`, async (t) => {
    const script = fileURLToPath(new URL('../scripts/build.mjs', import.meta.url));
    const cwd = await mkdtemp(join(tmpdir(), 'barista-menu-version-'));
    t.after(() => rm(cwd, {recursive: true, force: true}));
    await mkdir(join(cwd, 'src/catalog/data'), {recursive: true});
    await mkdir(join(cwd, 'dist'));
    await writeFile(join(cwd, 'dist/prior.txt'), 'Prior build');
    const data = {
      'starbucks-menu-directory.json': directory,
      'menu-recipes.json': mismatch === 'menu-recipes.json' ? {...recipes, directoryVersion: 'old-menu'} : recipes,
      'demo-price-book.json': mismatch === 'demo-price-book.json' ? {...book, menuVersion: 'old-menu'} : book,
    };
    for (const [filename, contents] of Object.entries(data)) {
      await writeFile(join(cwd, 'src/catalog/data', filename), JSON.stringify(contents));
    }
    const result = spawnSync(process.execPath, [script], {cwd, encoding: 'utf8'});
    assert.equal(result.status, 1);
    assert.equal(await readFile(join(cwd, 'dist/prior.txt'), 'utf8'), 'Prior build');
    assert.ok(result.stderr.includes(`${mismatch} must match directory version ${directory.version}`), result.stderr);
  });
}

test('the Worker serves content-fingerprinted browser assets with immutable caching', async (t) => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const cwd = await mkdtemp(join(tmpdir(), 'barista-assets-'));
  t.after(() => rm(cwd, {recursive: true, force: true}));
  for (const name of ['index.html', 'node_modules', 'package.json', 'src']) {
    await symlink(join(root, name), join(cwd, name));
  }
  execFileSync(process.execPath, [join(root, 'scripts/build.mjs')], {cwd});
  const {default: worker} = await import(pathToFileURL(join(cwd, 'dist/server/index.js')));
  const request = (path, method = 'GET') => worker.fetch(new Request('https://barista.test' + path, {method}), {});
  const page = await request('/');
  assert.equal(page.status, 200);
  assert.equal(page.headers.get('cache-control'), 'no-cache');
  const html = await page.text();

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
