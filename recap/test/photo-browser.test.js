const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');
const { chromium } = require('playwright-core');

const candidates = [process.env.CHROME_BIN, '/usr/bin/chromium', '/usr/bin/chromium-browser', '/usr/bin/google-chrome', path.join(os.homedir(), '.hermes/tools/chromium-1254/chrome-linux64/chrome')];
const executablePath = candidates.find(p => p && fs.existsSync(p));

test('profile photo remains round and account control works across viewport sizes and themes', { skip: !executablePath && 'Set CHROME_BIN to a Chromium executable', timeout: 30000 }, async t => {
  const publicDir = path.join(__dirname, '../public');
  const server = http.createServer((req, res) => {
    const files = { '/': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/style.css': ['style.css', 'text/css'], '/progress.css': ['progress.css', 'text/css'] };
    const entry = files[req.url];
    if (!entry) { res.writeHead(404).end(); return; }
    res.writeHead(200, { 'content-type': entry[1] });
    res.end(fs.readFileSync(path.join(publicDir, entry[0])));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox'] });
  t.after(() => browser.close());
  for (const width of [1280, 375]) for (const theme of ['dark', 'light']) {
    const context = await browser.newContext({ viewport: { width, height: 800 } });
    try {
      await context.addInitScript(value => localStorage.setItem('recap-theme', value), theme);
      await context.route('**/api/session', route => route.fulfill({ json: { name: 'Test', message: 'Test user', picture: 'https://lh3.googleusercontent.com/mock.svg' } }));
      await context.route('https://lh3.googleusercontent.com/mock.svg', route => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="240" height="80"><rect width="240" height="80" fill="red"/></svg>' }));
      const page = await context.newPage();
      await page.goto(`http://127.0.0.1:${server.address().port}/`);
      await page.locator('#profile-photo').evaluate(img => img.decode());
      const geometry = await page.locator('#profile-photo').evaluate(img => {
        const button = img.parentElement, rect = img.getBoundingClientRect(), b = button.getBoundingClientRect(), style = getComputedStyle(img);
        return { width: rect.width, height: rect.height, buttonWidth: b.width, buttonHeight: b.height, fit: style.objectFit, radius: style.borderRadius, naturalWidth: img.naturalWidth, naturalHeight: img.naturalHeight };
      });
      const label = `${width}px ${theme}: ${JSON.stringify(geometry)}`;
      assert.equal(await page.locator('html').getAttribute('data-theme'), theme);
      assert.equal(geometry.naturalWidth, 240, label);
      assert.equal(geometry.naturalHeight, 80, label);
      assert.equal(geometry.buttonWidth, 44, label);
      assert.equal(geometry.buttonHeight, 44, label);
      assert.equal(geometry.width, 42, label);
      assert.equal(geometry.height, 42, label);
      assert.equal(geometry.fit, 'cover', label);
      assert.equal(geometry.radius, '50%', label);
      await page.locator('#profile-toggle').click();
      assert.equal(await page.locator('#profile-toggle').getAttribute('aria-expanded'), 'true');
      assert.equal(await page.locator('#profile-panel').isVisible(), true);
      await page.locator('#profile-photo').dispatchEvent('error');
      assert.equal(await page.locator('#profile-photo').isVisible(), false);
      assert.equal(await page.locator('#profile-fallback').isVisible(), true);
      assert.equal(await page.locator('#profile-fallback svg').isVisible(), true);
      assert.equal(await page.locator('#profile-toggle').evaluate(el => getComputedStyle(el).borderRadius), '50%');
      await page.locator('#profile-toggle').click();
      assert.equal(await page.locator('#profile-panel').isVisible(), false);
    } finally { await context.close(); }
  }
});
