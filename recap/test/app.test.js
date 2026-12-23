const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp: realCreateApp } = require('../app');
// These tests exercise storage behavior after the separately tested auth boundary.
const createApp = options => realCreateApp({...options, auth:{handle:async()=>false, session:()=>({email:'test@example.com'}), originOk:()=>true}});

async function withServer(app, fn) {
  const server = http.createServer(app);
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try { await fn(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test('uploads a recording to private storage without returning credentials', async () => {
  let uploaded;
  const app = createApp({ upload: async (name, stream, type) => {
    const chunks = []; for await (const chunk of stream) chunks.push(chunk);
    uploaded = { name, body: Buffer.concat(chunks).toString(), type };
  }});
  await withServer(app, async url => {
    const res = await fetch(`${url}/api/upload`, {method:'POST', headers:{'x-file-name':'meeting.mp3','content-type':'audio/mpeg'}, body:'recording'});
    assert.equal(res.status, 201);
    const result = await res.json();
    assert.equal(result.message, 'Upload complete');
    assert.match(uploaded.name, /\.mp3$/);
    assert.equal(uploaded.body, 'recording');
    assert.equal(uploaded.type, 'audio/mpeg');
    assert.doesNotMatch(JSON.stringify(result), /connection|string|secret/i);
  });
});

test('rejects unsupported files and empty uploads before storage', async () => {
  const app = createApp({ upload: async () => { throw new Error('must not upload'); } });
  await withServer(app, async url => {
    for (const [name, body] of [['malware.exe','abc'], ['empty.mp3','']]) {
      const res = await fetch(`${url}/api/upload`, {method:'POST', headers:{'x-file-name':name,'content-type':'audio/mpeg'}, body});
      assert.equal(res.status, 400);
    }
  });
});

test('rejects uploads over configured size before storage', async () => {
  const app = createApp({maxBytes: 3, upload: async () => {throw new Error('must not upload');}});
  await withServer(app, async url => {
    const res = await fetch(`${url}/api/upload`, {method:'POST', headers:{'x-file-name':'large.mp3'}, body:'1234'});
    assert.equal(res.status, 413);
  });
});

test('storage failures return a generic response', async () => {
  const app = createApp({upload: async () => {throw new Error('secret credential');}});
  await withServer(app, async url => {
    const res = await fetch(`${url}/api/upload`, {method:'POST', headers:{'x-file-name':'meeting.mp3'}, body:'123'});
    assert.equal(res.status, 502);
    assert.doesNotMatch(await res.text(), /secret credential/);
  });
});

test('serves UI and assets using relative paths for a stripped prefix proxy', async () => {
  const app = createApp({upload: async () => {}});
  await withServer(app, async url => {
    const res = await fetch(`${url}/`);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.match(html, /src="\.\/app\.js"/);
    assert.match(html, /href="\.\/auth\/login"/);
    assert.match(html, /id="logout"/);
    assert.equal((await fetch(`${url}/app.js`)).status, 200);
  });
});
