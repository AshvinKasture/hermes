const test = require('node:test');
const assert = require('node:assert/strict');
const {Readable} = require('node:stream');
const {createUploader} = require('../storage');
test('forwards SDK progress and abort signal to uploadStream', async()=>{
  const controller = new AbortController(); let seen=0, passed;
  const fake={getContainerClient:()=>({getBlockBlobClient:()=>({uploadStream:async (stream, size, concurrency, options)=>{passed=options.abortSignal; options.onProgress({loadedBytes:2}); for await (const _ of stream) {} }})})};
  const upload=createUploader({AZURE_STORAGE_CONNECTION_STRING:'fake',AZURE_STORAGE_CONTAINER:'recordings'},()=>fake);
  await upload('a.mp3',Readable.from(['ab']),'audio/mpeg',{abortSignal:controller.signal,onProgress:e=>seen=e.loadedBytes});
  assert.equal(seen,2); assert.equal(passed,controller.signal);
});
