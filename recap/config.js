function number(env, name, fallback, max) {
  const raw = env[name] ?? String(fallback);
  const value = Number(raw);
  if (!/^[0-9]+$/.test(raw) || !Number.isSafeInteger(value) || value < 1 || value > max) throw new Error(`${name} must be a positive integer no greater than ${max}`);
  return value;
}
function getConfig(env) {
  return { maxBytes: number(env, 'MAX_UPLOAD_BYTES', 2 * 1024 ** 3, Number.MAX_SAFE_INTEGER), port: number(env, 'PORT', 9122, 65535) };
}
function getAuthConfig(env) {
  for (const name of ['GOOGLE_CLIENT_ID','GOOGLE_CLIENT_SECRET','RECAP_SESSION_SECRET','RECAP_ALLOWED_EMAIL','RECAP_PUBLIC_URL','RECAP_SESSION_DB']) {
    if (typeof env[name] !== 'string' || !env[name].trim()) throw new Error(`${name} is required`);
  }
  if (Buffer.byteLength(env.RECAP_SESSION_SECRET) < 32) throw new Error('RECAP_SESSION_SECRET must be at least 32 bytes');
  if (!/^[^\s@,]+@[^\s@,]+\.[^\s@,]+$/.test(env.RECAP_ALLOWED_EMAIL)) throw new Error('RECAP_ALLOWED_EMAIL is invalid');
  let url; try { url = new URL(env.RECAP_PUBLIC_URL); } catch { throw new Error('RECAP_PUBLIC_URL is invalid'); }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || !url.pathname.endsWith('/')) throw new Error('RECAP_PUBLIC_URL is invalid');
  return {clientId:env.GOOGLE_CLIENT_ID,clientSecret:env.GOOGLE_CLIENT_SECRET,sessionSecret:env.RECAP_SESSION_SECRET,allowedEmail:env.RECAP_ALLOWED_EMAIL,publicUrl:url.href,dbPath:env.RECAP_SESSION_DB};
}
module.exports = {getConfig, getAuthConfig};
