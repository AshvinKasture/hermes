const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createApp} = require('../app');
const {createAuth} = require('../auth');

const config = {clientId:'test-client', clientSecret:'test-secret', sessionSecret:'x'.repeat(40), allowedEmail:'owner@example.com', publicUrl:'https://example.com/recap/'};
async function serve(app, fn) { const s = http.createServer(app); await new Promise(r => s.listen(0, '127.0.0.1', r)); try { return await fn(`http://127.0.0.1:${s.address().port}`); } finally { await new Promise(r => s.close(r)); } }
const cookie = r => r.headers.get('set-cookie').split(';')[0];
function provider(email='owner@example.com', verified=true) {return {generateAuthUrl: ({state}) => `https://accounts.google.com/o/oauth2/auth?state=${state}`, getToken: async () => ({tokens:{id_token:'fake'}}), verifyIdToken: async () => ({getPayload: () => ({email, email_verified:verified})})};}
async function login(base) {
  const start = await fetch(`${base}/auth/login`, {redirect:'manual'});
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const callback = await fetch(`${base}/auth/google/callback?code=code&state=${state}`, {redirect:'manual', headers:{cookie:cookie(start)}});
  return {start, state, callback};
}
test('verified profile name is persisted and profile scope requested', async () => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(),'recap-test-')); let scopes;
 const google = {...provider(), generateAuthUrl: ({state,scope}) => {scopes=scope; return `https://accounts.google.com/?state=${state}`;}, verifyIdToken: async () => ({getPayload: () => ({email:'owner@example.com',email_verified:true,name:'Ada Example'})})};
 let auth = createAuth({...config,dbPath:path.join(dir,'s.db'),oauthClient:google});
 try {let saved; await serve(createApp({upload:async()=>{},auth}),async base=>{saved=cookie((await login(base)).callback); assert.ok(scopes.includes('profile'));});
 auth.close(); auth=createAuth({...config,dbPath:path.join(dir,'s.db'),oauthClient:google});
 await serve(createApp({upload:async()=>{},auth}),async base=>{const result=await (await fetch(`${base}/api/session`,{headers:{cookie:saved}})).json(); assert.equal(result.message,'owner@example.com'); assert.equal(result.name,'Ada Example');});
 } finally {auth.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('invalid profile names fall back without preventing sign-in', async () => {
 for (const name of [null, {}, '', '  ', 'a'.repeat(201), 'bad\nname']) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recap-test-'));
  const google={...provider(),verifyIdToken:async()=>({getPayload:()=>({email:config.allowedEmail,email_verified:true,name})})};
  const auth=createAuth({...config,dbPath:path.join(dir,'s.db'),oauthClient:google});
  try {await serve(createApp({upload:async()=>{},auth}),async base=>{const {callback}=await login(base); assert.equal(callback.status,302); const response=await fetch(`${base}/api/session`,{headers:{cookie:cookie(callback)}}); assert.equal((await response.json()).name,null);});}
  finally {auth.close();fs.rmSync(dir,{recursive:true,force:true});}
 }
});
test('old database migrates without invalidating existing signed sessions', async () => {
 const {DatabaseSync} = require('node:sqlite'); const {createHmac} = require('node:crypto');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recap-test-')); const dbPath=path.join(dir,'old.db'); const id='a'.repeat(43);
 const db=new DatabaseSync(dbPath); db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL); CREATE TABLE states (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)'); db.prepare('INSERT INTO sessions VALUES (?,?,?)').run(id,config.allowedEmail,Date.now()+60000); db.close();
 const auth=createAuth({...config,dbPath,oauthClient:provider()});
 try {const signed=`${id}.${createHmac('sha256',config.sessionSecret).update(id).digest('base64url')}`; await serve(createApp({upload:async()=>{},auth}),async base=>{const response=await fetch(`${base}/api/session`,{headers:{cookie:`recap_session=${signed}`}}); assert.equal(response.status,200); assert.deepEqual(await response.json(),{message:config.allowedEmail,name:null,picture:null});});}
 finally {auth.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('OAuth state, authorized upload, CSRF, logout and persistent session', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'recap-test-')); const dbPath = path.join(dir,'sessions.db');
  let auth = createAuth({...config, dbPath, oauthClient:provider()});
  let count = 0;
  const upload = async (name, stream) => {for await (const _ of stream) {} count++;};
  try {
    let saved;
    await serve(createApp({upload, auth}), async base => {
      const {start,state,callback} = await login(base);
      assert.match(start.headers.get('set-cookie'), /HttpOnly/); assert.match(start.headers.get('set-cookie'), /Secure/); assert.match(start.headers.get('set-cookie'), /SameSite=Lax/); assert.match(start.headers.get('set-cookie'), /Path=\/recap\//);
      assert.equal(callback.status, 302); assert.equal(callback.headers.get('location'), '/recap/');
      assert.match(callback.headers.get('set-cookie'), /HttpOnly/); assert.match(callback.headers.get('set-cookie'), /Secure/); assert.match(callback.headers.get('set-cookie'), /SameSite=Lax/); assert.match(callback.headers.get('set-cookie'), /Path=\/recap\//);
      saved = cookie(callback);
      assert.equal((await fetch(`${base}/api/session`, {headers:{cookie:saved+'x'}})).status,401);
      const replay = await fetch(`${base}/auth/google/callback?code=code&state=${state}`, {redirect:'manual',headers:{cookie:cookie(start)}}); assert.equal(replay.status, 400);
      const opts = {method:'POST',headers:{cookie:saved,'x-file-name':'test.mp3'},body:'abc'};
      assert.equal((await fetch(`${base}/api/upload`, opts)).status, 403);
      assert.equal((await fetch(`${base}/api/upload`, {...opts,headers:{...opts.headers,origin:'https://evil.example'}})).status, 403);
      assert.equal((await fetch(`${base}/api/upload`, {...opts,headers:{...opts.headers,origin:'https://example.com'}})).status, 201);
      assert.equal(count,1);
    });
    auth.close(); auth = createAuth({...config, dbPath, oauthClient:provider()});
    await serve(createApp({upload, auth}), async base => {
      assert.equal((await fetch(`${base}/api/session`, {headers:{cookie:saved}})).status, 200);
      assert.equal((await fetch(`${base}/auth/logout`, {method:'POST',headers:{cookie:saved,origin:'https://evil.example'}})).status,403);
      assert.equal((await fetch(`${base}/auth/logout`, {method:'POST',headers:{cookie:saved,origin:'https://example.com'}})).status,200);
      assert.equal((await fetch(`${base}/api/session`, {headers:{cookie:saved}})).status,401);
    });
  } finally {auth.close(); fs.rmSync(dir,{recursive:true,force:true});}
});
test('changing the allowed email invalidates existing sessions', async () => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(),'recap-test-')); const dbPath = path.join(dir,'s.db'); let auth = createAuth({...config,dbPath,oauthClient:provider()});
 try {
  let saved; await serve(createApp({upload:async()=>{},auth}),async base=>{saved = cookie((await login(base)).callback);});
  auth.close(); auth = createAuth({...config,allowedEmail:'new@example.com',dbPath,oauthClient:provider()});
  await serve(createApp({upload:async()=>{},auth}),async base=>assert.equal((await fetch(`${base}/api/session`,{headers:{cookie:saved}})).status,401));
 } finally {auth.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('ID token verification failure denies access and login is rate limited', async () => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(),'recap-test-')); let audience;
 const google = {...provider(),verifyIdToken:async opts=>{audience=opts.audience; throw new Error('invalid signature');}};
 const auth = createAuth({...config,dbPath:path.join(dir,'s.db'),oauthClient:google});
 try { await serve(createApp({upload:async()=>{},auth}),async base=>{
  assert.equal((await login(base)).callback.status,403); assert.equal(audience,config.clientId);
  let response; for (let i=0;i<31;i++) response=await fetch(`${base}/auth/login`,{redirect:'manual'}); assert.equal(response.status,429);
 }); } finally {auth.close(); fs.rmSync(dir,{recursive:true,force:true});}
});
test('login limit is global despite varying direct peers and spoofed forwarded headers', async () => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(),'recap-test-')); const auth = createAuth({...config,dbPath:path.join(dir,'s.db'),oauthClient:provider()});
 try {
  for (let i=0; i<31; i++) {
   let status;
   const req = {method:'GET',url:'/auth/login',headers:{'x-forwarded-for':`192.0.2.${i}`},socket:{remoteAddress:`10.0.0.${i}`}};
   const res = {setHeader(){},writeHead(code){status=code;},end(){}};
   await auth.handle(req,res,'/auth/login');
   assert.equal(status, i < 30 ? 302 : 429);
  }
 } finally {auth.close();fs.rmSync(dir,{recursive:true,force:true});}
});
test('Google authorization URL uses external callback even when proxy strips prefix', async () => {
 const dir = fs.mkdtempSync(path.join(os.tmpdir(),'recap-test-')); const auth = createAuth({...config,dbPath:path.join(dir,'s.db')});
 try {await serve(createApp({upload:async()=>{},auth}),async base=>{
   const response = await fetch(`${base}/auth/login`,{redirect:'manual'});
   const target = new URL(response.headers.get('location'));
   assert.equal(target.hostname,'accounts.google.com');
   assert.equal(target.searchParams.get('redirect_uri'),'https://example.com/recap/auth/google/callback');
   assert.equal(target.searchParams.get('client_id'),config.clientId);
 });} finally {auth.close(); fs.rmSync(dir,{recursive:true,force:true});}
});
test('rejects wrong, unverified and missing identity and incorrect state', async () => {
 for (const [email,verified] of [['other@example.com',true],['owner@example.com',false],[null,true]]) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'recap-test-')); const auth = createAuth({...config,dbPath:path.join(dir,'s.db'),oauthClient:provider(email,verified)});
  try {await serve(createApp({upload:async()=>{},auth}),async base=>{const {start,callback} = await login(base); assert.equal(callback.status,403); assert.equal((await fetch(`${base}/auth/google/callback?code=code&state=wrong`,{headers:{cookie:cookie(start)}})).status,400);});} finally {auth.close();fs.rmSync(dir,{recursive:true,force:true});}
 }
});
