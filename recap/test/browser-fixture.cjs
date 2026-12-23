// Local-only UI fixture: no credentials, provider or storage access.
const http = require('node:http');
const {createApp} = require('../app');
let picture = null;
const auth = {
  session:()=>({email:'owner@example.com'}), originOk:()=>true,
  async handle(req,res,pathname) {
    if (pathname === '/test/photo') {picture = new URL(req.url,'http://localhost').searchParams.get('value'); res.writeHead(204); res.end(); return true;}
    if (pathname === '/api/session') {res.writeHead(200,{'content-type':'application/json'}); res.end(JSON.stringify({message:'owner@example.com',name:'Ada',picture})); return true;}
    if (pathname === '/auth/logout') {res.writeHead(200); res.end(); return true;}
    return false;
  }
};
http.createServer(createApp({upload:async()=>{},auth})).listen(0,'127.0.0.1',function(){console.log(this.address().port)});
