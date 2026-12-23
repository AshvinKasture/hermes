const test = require('node:test');
const assert = require('node:assert/strict');
const { getConfig } = require('../config');
const { getAuthConfig } = require('../config');

test('authentication configuration fails closed unless all settings are present', () => {
  assert.throws(() => getAuthConfig({}), /GOOGLE_CLIENT_ID/);
  const env = {GOOGLE_CLIENT_ID:'id', GOOGLE_CLIENT_SECRET:'secret', RECAP_SESSION_SECRET:'x'.repeat(40), RECAP_ALLOWED_EMAIL:'owner@example.com', RECAP_PUBLIC_URL:'https://example.com/recap/', RECAP_SESSION_DB:'/data/sessions.db'};
  assert.equal(getAuthConfig(env).publicUrl, env.RECAP_PUBLIC_URL);
  assert.throws(() => getAuthConfig({...env, RECAP_SESSION_SECRET:'short'}), /RECAP_SESSION_SECRET/);
  assert.throws(() => getAuthConfig({...env, RECAP_PUBLIC_URL:'http://example.com/recap/'}), /RECAP_PUBLIC_URL/);
});

test('validates limits and defaults at startup', () => {
  assert.equal(getConfig({}).maxBytes, 2147483648);
  assert.equal(getConfig({MAX_UPLOAD_BYTES:'1000', PORT:'1234'}).maxBytes, 1000);
  assert.throws(() => getConfig({MAX_UPLOAD_BYTES:'0'}), /MAX_UPLOAD_BYTES/);
  assert.throws(() => getConfig({PORT:'banana'}), /PORT/);
});

test('server exits cleanly when storage configuration is missing', () => {
  const { spawnSync } = require('node:child_process');
  const result = spawnSync(process.execPath, ['server.js'], {cwd: require('node:path').join(__dirname, '..'), env: {PATH:process.env.PATH}, encoding:'utf8', timeout:5000});
  assert.equal(result.status, 1);
  assert.match(result.stderr, /AZURE_STORAGE_CONNECTION_STRING/);
});
