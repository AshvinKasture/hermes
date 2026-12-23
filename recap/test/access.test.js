const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const {createApp} = require('../app');
const {createAuth} = require('../auth');

async function fixture(fn) {
  const google = {generateAuthUrl:({state})=>`https://accounts.google.com/?state=${state}`,getToken:async()=>({tokens:{id_token:'test'}}),verifyIdToken:async()=>({getPayload:()=>({email:'owner@example.com',email_verified:true})})};
  const auth = createAuth({clientId:'id',clientSecret:'secret',sessionSecret:'x'.repeat(40),allowedEmail:'owner@example.com',publicUrl:'https://example.com/recap/',dbPath:':memory:',oauthClient:google});
  const server = http.createServer(createApp({auth,upload:async()=>{}}));
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try { await fn(`http://127.0.0.1:${server.address().port}`); } finally {await new Promise(r=>server.close(r)); auth.close();}
}

test('studio documents and assets require a session, with prefix-aware redirects', async()=>fixture(async base=>{
  for (const method of ['GET','HEAD']) for (const path of ['/','/app.js','/style.css','/progress.css']) {
    const r=await fetch(base+path,{method,redirect:'manual'});
    assert.equal(r.status,302,`${method} ${path}`);
    assert.equal(r.headers.get('location'),'/recap/sign-in');
    assert.match(r.headers.get('cache-control'),/no-store/);
  }
}));

test('sign-in page is public and has a prefix-relative Google link', async()=>fixture(async base=>{
  const r=await fetch(`${base}/sign-in?next=https://evil.example/`,{redirect:'manual'});
  assert.equal(r.status,200);
  const html=await r.text();
  assert.match(html,/Sign in with Google/);
  assert.match(html,/href="\.\/auth\/login"/);
  assert.doesNotMatch(html,/Recording studio|evil\.example/);
  for (const path of ['/sign-in.css','/sign-in.js']) assert.equal((await fetch(base+path)).status,200);
}));

test('OAuth creates session granting studio access, logout revokes it', async()=>fixture(async base=>{
  const start=await fetch(base+'/auth/login',{redirect:'manual'});
  const state=new URL(start.headers.get('location')).searchParams.get('state');
  const oauthCookie=start.headers.get('set-cookie').split(';')[0];
  const callback=await fetch(`${base}/auth/google/callback?code=synthetic&state=${state}`,{redirect:'manual',headers:{cookie:oauthCookie}});
  assert.equal(callback.headers.get('location'),'/recap/');
  const cookie=callback.headers.get('set-cookie').split(';')[0];
  for (const method of ['GET','HEAD']) for (const path of ['/','/app.js','/style.css','/progress.css']) {
    assert.equal((await fetch(base+path,{method,headers:{cookie},redirect:'manual'})).status,200,`${method} ${path}`);
  }
  assert.equal((await fetch(base+'/auth/logout',{method:'POST',headers:{cookie,origin:'https://example.com'}})).status,200);
  assert.equal((await fetch(base+'/',{headers:{cookie},redirect:'manual'})).headers.get('location'),'/recap/sign-in');
  assert.equal((await fetch(base+'/api/session',{headers:{cookie}})).status,401);
  assert.equal((await fetch(base+'/api/upload',{method:'POST',body:'x'})).status,401);
}));
