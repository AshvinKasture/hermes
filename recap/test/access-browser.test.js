const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');
const {chromium} = require('playwright-core');
const {createApp} = require('../app');
const executablePath = [process.env.CHROME_BIN,'/usr/bin/chromium','/usr/bin/chromium-browser','/usr/bin/google-chrome',path.join(os.homedir(),'.hermes/tools/chromium-1254/chrome-linux64/chrome')].find(x=>x && fs.existsSync(x));

test('prefixed browser flow enforces login, logout and expired session', {skip:!executablePath && 'No Chromium',timeout:30000}, async t=>{
  let signedIn=false;
  const auth={signInPath:'/recap/sign-in',session:()=>signedIn?{email:'test@example.com'}:null,originOk:()=>true,async handle(req,res,p){
    if(p==='/auth/login'){signedIn=true;res.writeHead(302,{location:'/recap/'}).end();return true;}
    if(p==='/auth/logout'){signedIn=false;res.writeHead(200).end();return true;}
    if(p==='/api/session'){res.writeHead(signedIn?200:401,{'content-type':'application/json'}).end(JSON.stringify({message:'test@example.com'}));return true;}
    return false;
  }};
  const app=createApp({auth,upload:async()=>{}});
  const server=http.createServer((req,res)=>{if(!req.url.startsWith('/recap/')) return res.writeHead(404).end();req.url=req.url.slice('/recap'.length);app(req,res);});
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});t.after(()=>browser.close());
  const base=`http://127.0.0.1:${server.address().port}/recap/`;
  for (const width of [375,1280]) for (const theme of ['dark','light']) {
    signedIn=false;
    const context=await browser.newContext({viewport:{width,height:800}});
    try {
      await context.addInitScript(value=>localStorage.setItem('recap-theme',value),theme);
      const page=await context.newPage(); const errors=[];page.on('pageerror',e=>errors.push(e.message));
      await page.goto(base);assert.equal(new URL(page.url()).pathname,'/recap/sign-in');
      assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
      assert.equal(await page.locator('body').evaluate(e=>e.scrollWidth<=window.innerWidth),true);
      await page.getByRole('link',{name:'Sign in with Google'}).click();
      await page.waitForURL(base);await page.locator('#profile-toggle').click();await page.locator('#logout').click();
      await page.waitForURL('**/recap/sign-in',{timeout:3000});
      assert.equal((await page.request.get(base+'app.js',{maxRedirects:0})).status(),302);
      await page.getByRole('link',{name:'Sign in with Google'}).click();await page.waitForURL(base);
      signedIn=false; await page.reload();await page.waitForURL('**/recap/sign-in');
      assert.deepEqual(errors,[]);
    } finally {await context.close();}
  }
});

test('session expiry while the studio is open redirects to sign-in', {skip:!executablePath && 'No Chromium',timeout:15000}, async t=>{
  const server=http.createServer((req,res)=>{
    const p=new URL(req.url,'http://localhost').pathname;
    if(p==='/recap/api/session') return res.writeHead(401).end();
    if(p==='/recap/sign-in') return res.writeHead(200).end('sign in');
    const files={'/recap/':'index.html','/recap/app.js':'app.js','/recap/style.css':'style.css','/recap/progress.css':'progress.css'};
    if(!files[p]) return res.writeHead(404).end();
    res.writeHead(200,{'content-type':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/html'}).end(fs.readFileSync(path.join(__dirname,'../public',files[p])));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});t.after(()=>browser.close());
  const page=await browser.newPage();await page.goto(`http://127.0.0.1:${server.address().port}/recap/`);
  await page.waitForURL('**/recap/sign-in',{timeout:3000});
});

test('an idle open studio notices session expiry', {skip:!executablePath && 'No Chromium',timeout:15000}, async t=>{
  let active=true;
  const server=http.createServer((req,res)=>{
    const p=new URL(req.url,'http://localhost').pathname;
    if(p==='/recap/api/session') return res.writeHead(active?200:401,{'content-type':'application/json'}).end(JSON.stringify({message:'test'}));
    if(p==='/recap/sign-in') return res.writeHead(200).end('sign in');
    const files={'/recap/':'index.html','/recap/app.js':'app.js','/recap/style.css':'style.css','/recap/progress.css':'progress.css'};
    if(!files[p]) return res.writeHead(404).end();
    res.writeHead(200,{'content-type':p.endsWith('.js')?'text/javascript':p.endsWith('.css')?'text/css':'text/html'}).end(fs.readFileSync(path.join(__dirname,'../public',files[p])));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));
  const browser=await chromium.launch({executablePath,headless:true,args:['--no-sandbox']});t.after(()=>browser.close());
  const page=await browser.newPage(); await page.clock.install();
  await page.goto(`http://127.0.0.1:${server.address().port}/recap/`);
  await page.locator('#profile-toggle').waitFor({state:'visible'});active=false;
  await page.clock.fastForward('01:00');
  await page.waitForURL('**/recap/sign-in',{timeout:3000});
});
