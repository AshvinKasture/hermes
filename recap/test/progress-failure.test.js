const test=require('node:test'), assert=require('node:assert/strict'), http=require('node:http');
const {randomUUID}=require('node:crypto');
const {createApp}=require('../app');
const auth={handle:async()=>false,session:()=>({email:'owner@example.com'}),originOk:()=>true};
test('storage failure retains only generic failed state',async()=>{
 const app=createApp({auth,upload:async(name,stream,type,opts)=>{for await(const _ of stream){} opts.onProgress({loadedBytes:2});throw new Error('private credential');}});
 const server=http.createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));const base=`http://127.0.0.1:${server.address().port}`,id=randomUUID();
 try {const res=await fetch(base+'/api/upload',{method:'POST',headers:{'x-upload-id':id,'x-file-name':'a.mp3'},body:'abc'});assert.equal(res.status,502);assert.doesNotMatch(await res.text(),/private credential/);const status=await fetch(base+'/api/upload-status/'+id);assert.deepEqual(await status.json(),{state:'failed',loadedBytes:2,totalBytes:3});} finally {server.closeAllConnections();await new Promise(r=>server.close(r));}
});
test('disconnect aborts storage and marks transfer failed',async()=>{
 let ready;const started=new Promise(r=>ready=r);
 const app=createApp({auth,upload:async(name,stream,type,opts)=>{stream.on('error',()=>{});ready();await new Promise((resolve,reject)=>opts.abortSignal.addEventListener('abort',()=>reject(new Error('aborted'))));}});
 const server=http.createServer(app);await new Promise(r=>server.listen(0,'127.0.0.1',r));const port=server.address().port,id=randomUUID();
 try {const req=http.request({host:'127.0.0.1',port,path:'/api/upload',method:'POST',headers:{'x-upload-id':id,'x-file-name':'a.mp3','content-length':'100'}});req.on('error',()=>{});req.write('abc');await started;req.destroy();await new Promise(r=>setTimeout(r,50));const status=await fetch(`http://127.0.0.1:${port}/api/upload-status/${id}`);assert.equal((await status.json()).state,'failed');} finally {server.closeAllConnections();await new Promise(r=>server.close(r));}
});
