const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const html = fs.readFileSync(require('node:path').join(__dirname, '../public/index.html'), 'utf8');
test('profile is an accessible collapsed icon toggle with hidden details', () => {
  assert.match(html, /<button\b[^>]*id="profile-toggle"[^>]*aria-expanded="false"[^>]*aria-controls="profile-panel"/);
  assert.match(html, /id="profile-panel"[^>]*hidden/);
  assert.match(html, /id="profile-name"/);
  assert.match(html, /id="account"/);
  assert.match(html, /id="logout"/);
});
test('profile styling uses a positioned responsive panel', () => {
  const css = fs.readFileSync(require('node:path').join(__dirname, '../public/progress.css'), 'utf8');
  assert.match(css, /\.account-menu\{[^}]*position:relative/);
  assert.match(css, /\.profile-panel\{[^}]*position:absolute/);
});
test('workspace exposes navigation, a theme control and the recording upload', () => {
  assert.match(html, /<nav\b[^>]*aria-label="Workspace"/);
  assert.match(html, /id="theme-toggle"/);
  assert.match(html, /id="upload"/);
  assert.match(html, /id="file"[^>]*type="file"/);
  assert.match(html, /id="status"[^>]*role="status"/);
});
