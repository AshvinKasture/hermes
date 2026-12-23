const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {randomUUID} = require('node:crypto');
const {createApp} = require('../app');

test('reports owner-only Azure progress until storage commit', async () => {
  let release, started;
  const ready = new Promise(r => started = r);
  const gate = new Promise(r => release = r);
  const auth = {handle:async()=>false, session:req => req.headers['x-user'] ? {email:req.headers['x-user']} : null, originOk:()=>true};
  const app = createApp({auth, upload:async (name, stream, type, options) => {
    for await (const chunk of stream) options.onProgress({loadedBytes:chunk.length});
    started(); await gate;
  }});
  const server = http.createServer(app); await new Promise(r=>server.listen(0,'127.0.0.1',r));
  const url = `http://127.0.0.1:${server.address().port}`, id=randomUUID();
  const headers={'x-user':'owner@example.com','x-upload-id':id,'x-file-name':'a.mp3'};
  try {
    const upload = fetch(`${url}/api/upload`,{method:'POST',headers,body:'abc'});
    await Promise.race([ready, upload.then(() => { throw new Error('upload ended before reporting Azure progress'); })]);
    const status=await fetch(`${url}/api/upload-status/${id}`,{headers});
    assert.equal(status.status,200); assert.equal(status.headers.get('cache-control'),'no-store');
    assert.deepEqual(await status.json(),{state:'uploading',loadedBytes:3,totalBytes:3});
    assert.equal((await fetch(`${url}/api/upload-status/${id}`,{headers:{'x-user':'other@example.com'}})).status,404);
    assert.equal((await fetch(`${url}/api/upload-status/${id}`)).status,401);
    const second = fetch(`${url}/api/upload`,{method:'POST',headers:{...headers,'x-user':'other@example.com'},body:'abc'});
    await new Promise(r=>setTimeout(r,25));
    release(); assert.equal((await upload).status,201);
    assert.equal((await second).status,201);
    const done=await fetch(`${url}/api/upload-status/${id}`,{headers});
    assert.equal((await done.json()).state,'complete');
  } finally {release(); server.closeAllConnections(); await new Promise(r=>server.close(r));}
});
