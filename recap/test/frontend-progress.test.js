const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const path = require('node:path');
const html = readFileSync(path.join(__dirname,'../public/index.html'),'utf8');

test('account controls are in the top bar and transfers have separate labeled meters',()=>{
  const header=html.match(/<header class="topbar">[\s\S]*?<\/header>/)[0];
  assert.match(header,/id="account"/); assert.match(header,/id="logout"/);
  assert.match(html,/id="browser-progress"/); assert.match(html,/id="azure-progress"/);
  assert.match(html,/Browser to server/); assert.match(html,/Server to Azure/);
});
