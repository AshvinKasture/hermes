const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');
const storage = require('../storage');

test('requires private Azure configuration at startup', () => {
  assert.throws(() => storage.createUploader({}), /AZURE_STORAGE_CONNECTION_STRING/);
  assert.throws(() => storage.createUploader({AZURE_STORAGE_CONNECTION_STRING:'private'}), /AZURE_STORAGE_CONTAINER/);
});

test('streams into the configured container with content type', async () => {
  let captured;
  const fake = {getContainerClient(container) { return {getBlockBlobClient(name) {return {async uploadStream(stream, size, concurrency, options) {
    let body = ''; for await (const part of stream) body += part;
    captured = {container, name, body, size, concurrency, options};
  }}}}}};
  const upload = storage.createUploader({AZURE_STORAGE_CONNECTION_STRING:'private', AZURE_STORAGE_CONTAINER:'recordings'}, () => fake);
  await upload('id.mp3', Readable.from(['hello']), 'audio/mpeg');
  assert.equal(captured.container, 'recordings');
  assert.equal(captured.name, 'id.mp3');
  assert.equal(captured.body, 'hello');
  assert.equal(captured.options.blobHTTPHeaders.blobContentType, 'audio/mpeg');
  assert.equal(captured.concurrency, 2);
});
