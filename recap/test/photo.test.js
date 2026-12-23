const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {createAuth} = require('../auth');
const {createApp} = require('../app');
const config = {clientId:'id',clientSecret:'secret',sessionSecret:'x'.repeat(40),allowedEmail:'owner@example.com',publicUrl:'https://example.com/recap/'};
async function scenario(picture, check) {
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recap-photo-')); const dbPath=path.join(dir,'db');
 const oauthClient={generateAuthUrl:({state})=>`https://accounts.google.com/?state=${state}`,getToken:async()=>({tokens:{id_token:'token'}}),verifyIdToken:async()=>({getPayload:()=>({email:config.allowedEmail,email_verified:true,picture})})};
 let auth=createAuth({...config,dbPath,oauthClient}); let server;
 async function start(){server=http.createServer(createApp({upload:async()=>{},auth})); await new Promise(r=>server.listen(0,'127.0.0.1',r)); return `http://127.0.0.1:${server.address().port}`;}
 try {let base=await start(); const first=await fetch(base+'/auth/login',{redirect:'manual'}); const state=new URL(first.headers.get('location')).searchParams.get('state'); const callback=await fetch(`${base}/auth/google/callback?state=${state}&code=x`,{redirect:'manual',headers:{cookie:first.headers.get('set-cookie').split(';')[0]}}); assert.equal(callback.status,302); const cookie=callback.headers.get('set-cookie').split(';')[0]; await new Promise(r=>server.close(r)); auth.close(); auth=createAuth({...config,dbPath,oauthClient}); base=await start(); const response=await fetch(base+'/api/session',{headers:{cookie}}); await check(await response.json()); }
 finally {if(server?.listening) await new Promise(r=>server.close(r)); auth.close(); fs.rmSync(dir,{recursive:true,force:true});}
}
test('verified Google profile photo persists in the session',async()=>{const picture='https://lh3.googleusercontent.com/a/photo'; await scenario(picture,user=>assert.equal(user.picture,picture));});
test('untrusted or malformed pictures never leave the server',async()=>{
 for(const picture of [null, {}, '', 'http://lh3.googleusercontent.com/a', 'https://googleusercontent.com.evil.test/a', 'https://evilgoogleusercontent.com/a', 'https://u:p@googleusercontent.com/a', 'https://@googleusercontent.com/a', 'https://googleusercontent.com:444/a', 'https://googleusercontent.com\\@evil.test/a', 'https://googleusercontent.com/a\n', 'https://googleusercontent.com/'+ 'x'.repeat(2048)]) {
  await scenario(picture,user=>assert.equal(user.picture,null, String(picture)));
 }
});
test('concurrent startup migrates legacy sessions safely',async()=>{
 const {DatabaseSync}=require('node:sqlite'); const {spawn}=require('node:child_process');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'recap-migrate-')); const dbPath=path.join(dir,'db');
 const db=new DatabaseSync(dbPath); db.exec('CREATE TABLE sessions (id TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL); CREATE TABLE states (id TEXT PRIMARY KEY, expires INTEGER NOT NULL)'); db.close();
 const program=`const {createAuth}=require('./auth');const c=${JSON.stringify(config)}; const a=createAuth({...c,dbPath:process.argv[1]});a.close()`;
 try {await Promise.all(Array.from({length:8},()=>new Promise((resolve,reject)=>{const p=spawn(process.execPath,['-e',program,dbPath],{cwd:path.join(__dirname,'..')}); let error='';p.stderr.on('data',d=>error+=d);p.on('error',reject);p.on('exit',code=>code===0?resolve():reject(new Error(error)));})));
 const check=new DatabaseSync(dbPath); const names=check.prepare('PRAGMA table_info(sessions)').all().map(c=>c.name);check.close();assert.ok(names.includes('name'));assert.ok(names.includes('picture'));
 } finally {fs.rmSync(dir,{recursive:true,force:true});}
});
