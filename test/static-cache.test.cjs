'use strict';
// Static asset caching contract: Vite content-hashed assets under workbench/assets are
// immutable; entry HTML, workers, icons and other non-hashed files revalidate on every
// request with ETag/Last-Modified; conditional GET returns 304; APIs stay no-store;
// path traversal still gets 403.
const test = require('node:test'), assert = require('node:assert/strict');
const http = require('node:http'), fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const { spawn } = require('node:child_process'), { once } = require('node:events');
const root = path.resolve(__dirname, '..');

function request(url, options = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(new URL(url), { method: options.method || 'GET', headers: options.headers || {} }, res => {
      const chunks = [];
      res.on('data', b => chunks.push(b));
      res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') }));
    });
    req.on('error', reject);
    req.setTimeout(6000, () => req.destroy(Error('request timeout')));
    req.end();
  });
}

async function withStaticServer(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wopi-static-cache-'));
  const staticDir = path.join(dir, 'static');
  const files = {
    'workbench/assets/index-C1ipb469.js': 'console.log("hashed-index");\n',
    'workbench/assets/htmlMode-CG3-8vxd.js': 'export const htmlMode = 1;\n',
    'workbench/assets/KaTeX_Main-Bold-waoOVXN0.ttf': 'fake-font-bytes\n',
    'monaco-editor.html': '<!doctype html><title>editor</title>\n',
    'workbench/index.html': '<!doctype html><title>workbench</title>\n',
    'monaco/editor.worker.js': 'self.onmessage = () => {};\n',
    'monaco/preview-worker.js': 'self.onmessage = () => {};\n',
    'icon-64.png': 'not-a-real-png\n',
  };
  for (const [rel, body] of Object.entries(files)) {
    const full = path.join(staticDir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, body);
  }
  const mockFile = path.join(dir, 'doc.md');
  fs.writeFileSync(mockFile, '# cache fixture\n');
  const reserve = http.createServer();
  await new Promise(r => reserve.listen(0, '127.0.0.1', r));
  const port = reserve.address().port;
  await new Promise(r => reserve.close(r));
  const child = spawn(process.execPath, ['server.js'], {
    cwd: root,
    env: {
      ...process.env,
      PORT: String(port), BIND: '127.0.0.1', MOCK: '1', MOCK_FILE: mockFile,
      COLLAB_DATA_DIR: path.join(dir, 'rooms'), STATIC_DIR: staticDir,
      BASE_URL: 'http://127.0.0.1:' + port,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let output = '';
  child.stdout.on('data', x => { output += x; });
  child.stderr.on('data', x => { output += x; });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('server did not start: ' + output)), 8000);
      child.stdout.on('data', x => { if (x.toString().includes('listening')) { clearTimeout(timer); resolve(); } });
      child.once('exit', code => { clearTimeout(timer); reject(Error('server exited ' + code + ': ' + output)); });
    });
    return await fn({ base: 'http://127.0.0.1:' + port, files, output: () => output });
  } finally {
    child.kill('SIGTERM');
    await once(child, 'exit').catch(() => {});
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('content-hashed Vite assets are served immutable', { timeout: 20000 }, async () => {
  await withStaticServer(async ({ base, files }) => {
    for (const rel of [
      'workbench/assets/index-C1ipb469.js',
      'workbench/assets/htmlMode-CG3-8vxd.js',
      'workbench/assets/KaTeX_Main-Bold-waoOVXN0.ttf',
    ]) {
      const res = await request(base + '/static/' + rel);
      assert.equal(res.status, 200, rel);
      assert.equal(res.headers['cache-control'], 'public, max-age=31536000, immutable', rel);
      assert.equal(res.body, files[rel], rel);
      assert.ok(res.headers['etag'], rel + ' should still expose an ETag');
      assert.ok(res.headers['last-modified'], rel + ' should still expose Last-Modified');
    }
    const ttf = await request(base + '/static/workbench/assets/KaTeX_Main-Bold-waoOVXN0.ttf');
    assert.equal(ttf.headers['content-type'], 'font/ttf');
  });
});

test('non-hashed static files are no-cache with ETag and Last-Modified', { timeout: 20000 }, async () => {
  await withStaticServer(async ({ base, files }) => {
    for (const rel of [
      'monaco-editor.html',
      'workbench/index.html',
      'monaco/editor.worker.js',
      'monaco/preview-worker.js',
      'icon-64.png',
    ]) {
      const res = await request(base + '/static/' + rel);
      assert.equal(res.status, 200, rel);
      assert.equal(res.headers['cache-control'], 'no-cache', rel);
      assert.match(res.headers['etag'], /^W\/"[0-9]+-[0-9]+"$/, rel);
      assert.ok(!Number.isNaN(Date.parse(res.headers['last-modified'])), rel + ' Last-Modified must be a valid HTTP date');
      assert.equal(res.body, files[rel], rel);
    }
    const html = await request(base + '/static/monaco-editor.html');
    assert.equal(html.headers['content-type'], 'text/html; charset=utf-8');
    assert.equal(html.headers['cache-control'], 'no-cache', 'entry HTML must never be strongly cached');
  });
});

test('conditional GET revalidates to 304 with cache headers', { timeout: 20000 }, async () => {
  await withStaticServer(async ({ base }) => {
    const url = base + '/static/monaco-editor.html';
    const first = await request(url);
    assert.equal(first.status, 200);
    const etag = first.headers['etag'];
    const lastModified = first.headers['last-modified'];

    const byEtag = await request(url, { headers: { 'If-None-Match': etag } });
    assert.equal(byEtag.status, 304);
    assert.equal(byEtag.body, '');
    assert.equal(byEtag.headers['cache-control'], 'no-cache');
    assert.equal(byEtag.headers['etag'], etag);
    assert.equal(byEtag.headers['last-modified'], lastModified);

    const byEtagList = await request(url, { headers: { 'If-None-Match': 'W/"other", ' + etag } });
    assert.equal(byEtagList.status, 304);

    const byIms = await request(url, { headers: { 'If-Modified-Since': lastModified } });
    assert.equal(byIms.status, 304);
    assert.equal(byIms.headers['cache-control'], 'no-cache');
    assert.equal(byIms.headers['etag'], etag);

    const staleIms = await request(url, { headers: { 'If-Modified-Since': new Date(0).toUTCString() } });
    assert.equal(staleIms.status, 200);

    const mismatch = await request(url, { headers: { 'If-None-Match': 'W/"nope"' } });
    assert.equal(mismatch.status, 200);
    // If-None-Match takes precedence over If-Modified-Since per RFC 9110.
    const both = await request(url, { headers: { 'If-None-Match': 'W/"nope"', 'If-Modified-Since': lastModified } });
    assert.equal(both.status, 200);

    const hashed = await request(base + '/static/workbench/assets/index-C1ipb469.js');
    const hashed304 = await request(base + '/static/workbench/assets/index-C1ipb469.js', { headers: { 'If-None-Match': hashed.headers['etag'] } });
    assert.equal(hashed304.status, 304);
    assert.equal(hashed304.headers['cache-control'], 'public, max-age=31536000, immutable');
  });
});

test('API, healthz, discovery and launch redirect stay no-store', { timeout: 20000 }, async () => {
  await withStaticServer(async ({ base }) => {
    const health = await request(base + '/healthz');
    assert.equal(health.status, 200);
    assert.equal(health.headers['cache-control'], 'no-store');

    const discovery = await request(base + '/hosting/discovery');
    assert.equal(discovery.status, 200);
    assert.equal(discovery.headers['cache-control'], 'no-store');

    const api = await request(base + '/api/doc/missing');
    assert.equal(api.status, 404);
    assert.equal(api.headers['cache-control'], 'no-store');

    const wopi = base + '/mock/wopi/files/1';
    const shim = await request(base + '/wopi/edit?WOPISrc=' + encodeURIComponent(wopi) + '&access_token=mock');
    assert.equal(shim.status, 303);
    assert.equal(shim.headers['cache-control'], 'no-store');
  });
});

test('path traversal protection and 404s are unchanged', { timeout: 20000 }, async () => {
  await withStaticServer(async ({ base }) => {
    const traversal = await request(base + '/static/%2e%2e%2fpackage.json');
    assert.equal(traversal.status, 403, traversal.body);
    // URL normalisation collapses plain /static/../ to /package.json before routing.
    const collapsed = await request(base + '/static/../package.json');
    assert.equal(collapsed.status, 404);
    const missing = await request(base + '/static/does-not-exist.html');
    assert.equal(missing.status, 404);
  });
});
