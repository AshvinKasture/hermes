const { randomUUID } = require('node:crypto');
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const { Transform } = require('node:stream');

const extensions = new Set(['.mp3', '.m4a', '.wav', '.mp4', '.webm', '.ogg', '.aac', '.mov']);
const assets = { '/': ['index.html', 'text/html; charset=utf-8'], '/app.js': ['app.js', 'text/javascript; charset=utf-8'], '/style.css': ['style.css', 'text/css; charset=utf-8'], '/progress.css': ['progress.css', 'text/css; charset=utf-8'] };
const loginAssets = { '/sign-in': ['sign-in.html', 'text/html; charset=utf-8'], '/sign-in.css': ['sign-in.css', 'text/css; charset=utf-8'], '/sign-in.js': ['sign-in.js', 'text/javascript; charset=utf-8'] };
function send(res, status, message) {
  res.writeHead(status, {'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff'});
  res.end(JSON.stringify({message}));
}
function createApp({ upload, auth, maxBytes = 2 * 1024 * 1024 * 1024 }) {
  const active = new Map();
  const volumes = new Map();
  const progress = new Map();
  const idPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  function prune() {
    const now = Date.now();
    for (const [id, item] of progress) if (item.expires <= now) progress.delete(id);
  }
  return async (req, res) => {
    const pathname = new URL(req.url, 'http://localhost').pathname;
    if (auth && await auth.handle(req, res, pathname)) return;
    if ((req.method === 'GET' || req.method === 'HEAD') && (assets[pathname] || loginAssets[pathname])) {
      if (assets[pathname] && (!auth || !auth.session(req))) {
        res.writeHead(302, {'location':auth?.signInPath || '/sign-in', 'cache-control':'no-store', 'referrer-policy':'no-referrer'});
        return res.end();
      }
      try {
        const [file, type] = assets[pathname] || loginAssets[pathname];
        const data = await readFile(path.join(__dirname, 'public', file));
        res.writeHead(200, {'content-type':type, 'cache-control':'no-store', 'referrer-policy':'no-referrer', 'x-content-type-options':'nosniff', 'content-security-policy':"default-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; img-src 'self' https://googleusercontent.com https://*.googleusercontent.com; base-uri 'none'; frame-ancestors 'none'"});
        return res.end(req.method === 'HEAD' ? undefined : data);
      } catch { return send(res, 500, 'Unable to load application'); }
    }
    if (req.method === 'GET' && pathname.startsWith('/api/upload-status/')) {
      const user = auth && auth.session(req);
      if (!user) return send(res, 401, 'Sign in required');
      prune();
      const id = pathname.slice('/api/upload-status/'.length);
      const item = idPattern.test(id) && progress.get(`${user.email.toLowerCase()}\0${id}`);
      if (!item || item.owner !== user.email.toLowerCase()) return send(res, 404, 'Not found');
      res.writeHead(200, {'content-type':'application/json; charset=utf-8', 'cache-control':'no-store', 'x-content-type-options':'nosniff'});
      return res.end(JSON.stringify({state:item.state, loadedBytes:item.loadedBytes, totalBytes:item.totalBytes}));
    }
    if (req.method !== 'POST' || pathname !== '/api/upload') return send(res, 404, 'Not found');
    const user = auth && auth.session(req);
    if (!user) { req.resume(); return send(res, 401, 'Sign in required'); }
    if (!auth.originOk(req)) { req.resume(); return send(res, 403, 'Invalid origin'); }
    const length = Number(req.headers['content-length']);
    const name = req.headers['x-file-name'] || '';
    const extension = path.extname(name).toLowerCase();
    if (!extensions.has(extension) || !Number.isSafeInteger(length) || length <= 0) {
      req.resume(); return send(res, 400, 'Choose a non-empty supported recording');
    }
    if (length > maxBytes) { req.resume(); return send(res, 413, 'Recording exceeds the upload limit'); }
    const key = user.email.toLowerCase();
    const id = req.headers['x-upload-id'];
    prune();
    if (id !== undefined && (typeof id !== 'string' || !idPattern.test(id))) { req.resume(); return send(res, 400, 'Invalid upload ID'); }
    const progressKey = `${key}\0${id}`;
    if (id && (progress.has(progressKey) || progress.size >= 512)) { req.resume(); return send(res, 409, 'Upload unavailable'); }
    if ((active.get(key) || 0) >= 2) { req.resume(); return send(res, 429, 'Too many uploads'); }
    const now = Date.now();
    for (const [email, entry] of volumes) if (entry.until <= now) volumes.delete(email);
    const volume = volumes.get(key) || {bytes:0, count:0, until:now + 3600000};
    if (volume.count >= 20 || volume.bytes + length > 4 * maxBytes) { req.resume(); return send(res, 429, 'Upload limit reached'); }
    volume.bytes += length; volume.count++; volumes.set(key, volume);
    active.set(key, (active.get(key) || 0) + 1);
    const item = id ? {owner:key, state:'uploading', loadedBytes:0, totalBytes:length, expires:Date.now() + 3600000} : null;
    if (item) progress.set(progressKey, item);
    const controller = new AbortController();
    const abort = () => { controller.abort(); bounded.destroy(new Error('Upload interrupted')); };
    const type = (req.headers['content-type'] || 'application/octet-stream').split(';')[0].slice(0, 128);
    let received = 0;
    const bounded = new Transform({transform(chunk, encoding, callback) {
      received += chunk.length;
      if (item) item.expires = Date.now() + 3600000;
      if (received > length || received > maxBytes) return callback(new Error('Upload exceeds limit'));
      callback(null, chunk);
    }});
    req.on('aborted', abort);
    req.on('error', abort);
    res.on('close', () => { if (!res.writableFinished) abort(); });
    req.pipe(bounded);
    try {
      await upload(`${randomUUID()}${extension}`, bounded, type, {abortSignal:controller.signal, onProgress:({loadedBytes}) => {
        if (item && Number.isSafeInteger(loadedBytes) && loadedBytes >= item.loadedBytes && loadedBytes <= length) { item.loadedBytes = loadedBytes; item.expires = Date.now() + 3600000; }
      }});
      if (received !== length) throw new Error('Incomplete upload');
      if (controller.signal.aborted) throw new Error('Upload interrupted');
      if (item) { item.state = 'complete'; item.expires = Date.now() + 120000; }
      return send(res, 201, 'Upload complete');
    } catch {
      if (item) { item.state = 'failed'; item.expires = Date.now() + 120000; }
      req.unpipe(bounded); bounded.destroy(); req.resume();
      if (!res.destroyed) return send(res, 502, 'Upload failed. Please try again.');
    } finally {
      const remaining = active.get(key) - 1;
      if (remaining) active.set(key, remaining); else active.delete(key);
    }
  };
}
module.exports = { createApp };
