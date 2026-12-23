const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../public/app.js'), 'utf8');

test('profile safely displays identity and closes on Escape, outside click and logout', async () => {
  const handlers = {}, elements = {};
  function element(id) { return elements[id] ||= {hidden:false, textContent:'', attrs:{}, listeners:{}, setAttribute(k,v){this.attrs[k]=v;}, addEventListener(k,fn){this.listeners[k]=fn;}, querySelector(){return element('upload-button');}, contains(target){return target === this || target === element('profile-toggle') || target === element('profile-panel') || target === element('logout');}, focus(){this.focused=true;}, reset(){}}; }
  element('profile-panel').hidden = true;
  const document = {documentElement:{dataset:{}},querySelector(s){return element(s.slice(1));},addEventListener(k,fn){handlers[k]=fn;}};
  const evil = '<img src=x onerror=alert(1)>';
  const calls=[];
  let destination; const window={addEventListener(){},location:{replace(url){destination=url;}}};
  vm.runInNewContext(source,{window,document,setInterval(){},localStorage:{getItem(){return null;}},fetch:async (url,options)=>{calls.push([url,options]);return {ok:true,json:async()=>({message:'owner@example.com',name:evil})};}});
  handlers.DOMContentLoaded();
  await new Promise(resolve=>setImmediate(resolve));
  const toggle=element('profile-toggle'), panel=element('profile-panel');
  assert.equal(element('profile-name').textContent,evil);
  assert.equal(element('account').textContent,'owner@example.com');
  toggle.listeners.click(); assert.equal(panel.hidden,false); assert.equal(toggle.attrs['aria-expanded'],'true');
  handlers.keydown({key:'Escape'}); assert.equal(panel.hidden,true); assert.equal(toggle.focused,true); assert.equal(toggle.attrs['aria-expanded'],'false');
  toggle.listeners.click(); handlers.click({target:{}}); assert.equal(panel.hidden,true);
  toggle.listeners.click(); await element('logout').listeners.click(); assert.equal(destination,'./sign-in'); assert.equal(calls.at(-1)[0],'./auth/logout');
});
