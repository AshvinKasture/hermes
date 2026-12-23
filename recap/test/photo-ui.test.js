const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../public/app.js'),'utf8');
const html=fs.readFileSync(path.join(__dirname,'../public/index.html'),'utf8');
async function render(picture){
 const elements={}, handlers={};
 function el(id){return elements[id] ||= {hidden:false,attrs:{},listeners:{},setAttribute(k,v){this.attrs[k]=v},removeAttribute(k){delete this[k]},addEventListener(k,v){this.listeners[k]=v},querySelector(){return el('upload-button')},contains(){return false},reset(){},focus(){}}}
 el('profile-panel').hidden=true;
 const document={documentElement:{dataset:{}},querySelector:s=>el(s.slice(1)),addEventListener:(k,v)=>handlers[k]=v};
 vm.runInNewContext(source,{window:{addEventListener(){}},document,URL,setInterval(){},localStorage:{getItem(){return null}},fetch:async()=>({ok:true,json:async()=>({message:'a',picture})})});
 handlers.DOMContentLoaded(); await new Promise(r=>setImmediate(r)); return {el};
}
test('profile photo is decorative, no-referrer and falls back on image errors',async()=>{
 assert.match(html,/<img[^>]*id="profile-photo"[^>]*alt=""[^>]*referrerpolicy="no-referrer"/);
 const {el}=await render('https://lh3.googleusercontent.com/a/photo');
 assert.equal(el('profile-photo').src,'https://lh3.googleusercontent.com/a/photo');
 assert.equal(el('profile-photo').hidden,false); assert.equal(el('profile-fallback').hidden,true);
 el('profile-photo').listeners.error(); assert.equal(el('profile-photo').hidden,true); assert.equal(el('profile-fallback').hidden,false);
});
test('missing and untrusted photo URLs keep fallback visible',async()=>{
 for(const picture of [null,'https://googleusercontent.com.evil.test/a','https://evil.test/a','https://user@googleusercontent.com/a']) {
  const {el}=await render(picture); assert.equal(el('profile-photo').src,undefined); assert.equal(el('profile-fallback').hidden,false);
 }
});
