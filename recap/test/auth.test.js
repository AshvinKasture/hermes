const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createApp} = require('../app');

test('anonymous upload is rejected before storage', async () => {
  let called = false;
  const server = http.createServer(createApp({upload: async () => {called = true;}}));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/upload`, {method:'POST', headers:{'x-file-name':'test.mp3'}, body:'abc'});
    assert.equal(response.status, 401);
    assert.equal(called, false);
  } finally { await new Promise(resolve => server.close(resolve)); }
});
