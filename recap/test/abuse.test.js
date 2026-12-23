const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createApp} = require('../app');

async function serve(app, fn) {
  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  try { await fn(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(r => server.close(r)); }
}
const auth = {handle:async()=>false, session:req=>({email:req.headers['x-test-user']}), originOk:()=>true};
const post = (base, user, body='abc') => fetch(`${base}/api/upload`, {method:'POST', headers:{'x-test-user':user,'x-file-name':'meeting.mp3'}, body});

test('limits concurrent uploads per authenticated user and releases the slot', async () => {
  let release; const gate = new Promise(r => {release = r;});
  let entered; const started = new Promise(r => {entered = r;});
  let count = 0;
  const app = createApp({auth, upload:async (name, stream) => {for await (const chunk of stream) {} if (++count === 2) entered(); await gate;}});
  await serve(app, async base => {
    const a = post(base, 'owner@example.com'); const b = post(base, 'OWNER@example.com');
    await started;
    const third = post(base, 'owner@example.com');
    const status = await Promise.race([third.then(r => r.status), new Promise(r => setTimeout(() => r('blocked'), 200))]);
    release(); assert.equal(status, 429);
    assert.equal((await a).status, 201); assert.equal((await b).status, 201);
    assert.equal((await post(base, 'owner@example.com')).status, 201);
  });
});

test('hourly request count resets and failed requests release concurrency', async () => {
  let now = Date.now(); const realNow = Date.now; Date.now = () => now;
  let calls = 0;
  const app = createApp({auth, maxBytes:100, upload:async (name, stream) => {for await (const chunk of stream) {} calls++; if (calls === 1) throw new Error('failed');}});
  try { await serve(app, async base => {
    assert.equal((await post(base, 'owner@example.com', 'x')).status, 502);
    for (let i=1; i<20; i++) assert.equal((await post(base, 'owner@example.com', 'x')).status, 201);
    assert.equal((await post(base, 'owner@example.com', 'x')).status, 429);
    now += 3600000;
    assert.equal((await post(base, 'owner@example.com', 'x')).status, 201);
  }); } finally { Date.now = realNow; }
});

test('reserves hourly volume per user before streaming, including failed uploads', async () => {
  let uploads = 0;
  const app = createApp({auth, maxBytes:3, upload:async (name, stream) => {uploads++; for await (const chunk of stream) {} if (uploads === 1) throw new Error('storage error');}});
  await serve(app, async base => {
    assert.equal((await post(base, 'owner@example.com')).status, 502);
    for (let i=0; i<3; i++) assert.equal((await post(base, 'OWNER@example.com')).status, 201);
    assert.equal((await post(base, 'owner@example.com')).status, 429);
    assert.equal(uploads, 4);
    assert.equal((await post(base, 'other@example.com')).status, 201);
  });
});
