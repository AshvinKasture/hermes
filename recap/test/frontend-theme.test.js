const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync(require('node:path').join(__dirname, '../public/app.js'), 'utf8');

test('theme is applied before DOM readiness and defaults to dark', () => {
  const root = {dataset:{}};
  const element = {querySelector(){return element;}, addEventListener(){}};
  const document = {documentElement:root, addEventListener(){}, querySelector(){ return element; }};
  vm.runInNewContext(source, {document, localStorage:{getItem(){return null;}}, fetch(){return new Promise(() => {});}});
  assert.equal(root.dataset.theme, 'dark');
});

test('theme toggle persists the choice and updates its accessible state', () => {
  const handlers = {};
  const attrs = {};
  const toggle = {addEventListener(event, fn){handlers[event] = fn;}, setAttribute(k,v){attrs[k] = v;}};
  const element = {querySelector(){return element;}, addEventListener(){}};
  const root = {dataset:{}};
  const document = {documentElement:root, addEventListener(event, fn){if(event === 'DOMContentLoaded') handlers.ready = fn;}, querySelector(s){return s === '#theme-toggle' ? toggle : element;}};
  const storage = {getItem(){return null;}, setItem(k,v){this[k] = v;}};
  vm.runInNewContext(source, {window:{addEventListener(){}},document,setInterval(){}, localStorage:storage, fetch(){return new Promise(() => {});}});
  handlers.ready();
  handlers.click();
  assert.equal(root.dataset.theme, 'light');
  assert.equal(storage['recap-theme'], 'light');
  assert.equal(attrs['aria-pressed'], 'true');
});
