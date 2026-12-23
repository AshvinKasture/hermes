const {randomBytes, createHmac, timingSafeEqual} = require('node:crypto');
const {DatabaseSync} = require('node:sqlite');
const {OAuth2Client} = require('google-auth-library');
const SESSION_MS = 7 * 24 * 60 * 60 * 1000;
const STATE_MS = 10 * 60 * 1000;
function googlePicture(value) {
  if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/.test(value) || value.split('/')[2].includes('@')) return null;
  try {
    const image = new URL(value);
    if (image.protocol !== 'https:' || image.username || image.password || image.port || !/^(?:[a-z0-9-]+\.)*googleusercontent\.com$/i.test(image.hostname)) return null;
    return image.href;
  } catch { return null; }
}
function createAuth({clientId, clientSecret, sessionSecret, allowedEmail, publicUrl, dbPath, oauthClient}) {
  if (!clientId || !clientSecret || typeof sessionSecret !== 'string' || Buffer.byteLength(sessionSecret) < 32 || !allowedEmail || !dbPath) throw new Error('Invalid authentication configuration');
  let url; try { url = new URL(publicUrl); } catch { throw new Error('Invalid authentication configuration'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/')) throw new Error('Invalid authentication configuration');
  const base = url.pathname;
  const callback = new URL('auth/google/callback', url).href;
  const google = oauthClient || new OAuth2Client(clientId, clientSecret, callback);
  const db = new DatabaseSync(dbPath);
  db.exec('PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, email TEXT NOT NULL, expires INTEGER NOT NULL); CREATE TABLE IF NOT EXISTS states (id TEXT PRIMARY KEY, expires INTEGER NOT NULL);');
  for (const column of ['name', 'picture']) {
    if (!db.prepare('PRAGMA table_info(sessions)').all().some(item => item.name === column)) {
      try { db.exec(`ALTER TABLE sessions ADD COLUMN ${column} TEXT`); }
      catch (error) { if (!db.prepare('PRAGMA table_info(sessions)').all().some(item => item.name === column)) throw error; }
    }
  }
  const token = () => randomBytes(32).toString('base64url');
  const sign = value => createHmac('sha256', sessionSecret).update(value).digest('base64url');
  const seal = value => `${value}.${sign(value)}`;
  const unseal = value => {
    if (typeof value !== 'string' || !/^[\w-]{43}\.[\w-]{43}$/.test(value)) return null;
    const [id, mac] = value.split('.'); const a = Buffer.from(mac); const b = Buffer.from(sign(id));
    return a.length === b.length && timingSafeEqual(a,b) ? id : null;
  };
  const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').map(x => x.trim().split('=').slice(0,2)).filter(x => x.length === 2));
  const setCookie = (res, name, value, maxAge) => res.setHeader('Set-Cookie', `${name}=${value}; Path=${base}; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`);
  const json = (res, status, message) => {res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); res.end(JSON.stringify({message}));};
  const redirect = (res, to) => {res.writeHead(302, {'location':to,'cache-control':'no-store','referrer-policy':'no-referrer'}); res.end();};
  const sessionId = req => unseal(cookies(req).recap_session);
  const session = req => {const id = sessionId(req); if (!id) return null; const user = db.prepare('SELECT email, name, picture FROM sessions WHERE id=? AND expires>?').get(id, Date.now()); return user && user.email.toLowerCase() === allowedEmail.toLowerCase() ? user : null;};
  const originOk = req => req.headers.origin === url.origin;
  // Global per-process limit: never derive client identity from proxy headers.
  let attempts = {count:0, until:0};
  function limited() {
    const now = Date.now();
    if (attempts.until <= now) attempts = {count:0, until:now + 60000};
    return ++attempts.count > 30;
  }
  async function handle(req, res, pathname) {
    if ((pathname === '/auth/login' || pathname === '/auth/google/callback') && limited(req)) {json(res,429,'Too many sign-in attempts'); return true;}
    if (pathname === '/auth/login' && req.method === 'GET') {
      const state = token(); db.prepare('DELETE FROM states WHERE expires<=?').run(Date.now()); db.prepare('INSERT INTO states VALUES (?,?)').run(state,Date.now()+STATE_MS);
      setCookie(res,'recap_oauth',seal(state),600);
      return redirect(res,google.generateAuthUrl({access_type:'online',scope:['openid','email','profile'],state})), true;
    }
    if (pathname === '/auth/google/callback' && req.method === 'GET') {
      const params = new URL(req.url,'http://localhost').searchParams;
      const state = params.get('state'); const fromCookie = unseal(cookies(req).recap_oauth);
      if (!state || state !== fromCookie || !/^[\w-]{43}$/.test(state)) {json(res,400,'Invalid sign-in state'); return true;}
      const row = db.prepare('DELETE FROM states WHERE id=? AND expires>? RETURNING id').get(state,Date.now());
      if (!row || !params.get('code')) {json(res,400,'Invalid sign-in state'); return true;}
      try {
        const {tokens} = await google.getToken(params.get('code'));
        if (!tokens.id_token) throw new Error('No identity token');
        const ticket = await google.verifyIdToken({idToken:tokens.id_token,audience:clientId});
        const payload = ticket.getPayload();
        if (!payload || payload.email_verified !== true || typeof payload.email !== 'string' || payload.email.toLowerCase() !== allowedEmail.toLowerCase()) {json(res,403,'Access denied'); return true;}
        const old = sessionId(req); if (old) db.prepare('DELETE FROM sessions WHERE id=?').run(old);
        const name = typeof payload.name === 'string' && payload.name.trim() && payload.name.length <= 200 && !/[\u0000-\u001f\u007f]/.test(payload.name) ? payload.name.trim() : null;
        const picture = googlePicture(payload.picture);
        const id = token(); db.prepare('DELETE FROM sessions WHERE expires<=?').run(Date.now()); db.prepare('INSERT INTO sessions (id,email,expires,name,picture) VALUES (?,?,?,?,?)').run(id,payload.email,Date.now()+SESSION_MS,name,picture);
        setCookie(res,'recap_session',seal(id),SESSION_MS/1000); redirect(res,base);
      } catch {json(res,403,'Sign-in failed');}
      return true;
    }
    if (pathname === '/api/session' && req.method === 'GET') {const user = session(req); if (!user) json(res,401,'Sign in required'); else {res.writeHead(200, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'}); res.end(JSON.stringify({message:user.email,name:user.name,picture:googlePicture(user.picture)}));} return true;}
    if (pathname === '/auth/logout' && req.method === 'POST') {
      if (!originOk(req)) {json(res,403,'Invalid origin'); return true;}
      const id = sessionId(req); if (id) db.prepare('DELETE FROM sessions WHERE id=?').run(id);
      setCookie(res,'recap_session','',0); json(res,200,'Signed out'); return true;
    }
    return false;
  }
  return {handle, session, originOk, signInPath:`${base}sign-in`, close:()=>db.close()};
}
module.exports = {createAuth};
