const http = require('node:http');
const { createApp } = require('./app');
const { createUploader } = require('./storage');
const { getConfig, getAuthConfig } = require('./config');
const { createAuth } = require('./auth');
try {
  const {port, maxBytes} = getConfig(process.env);
  const upload = createUploader(process.env);
  const auth = createAuth(getAuthConfig(process.env));
  const app = createApp({upload, maxBytes, auth});
  const server = http.createServer((req,res) => { app(req,res).catch(() => {if (!res.headersSent) res.writeHead(500, {'cache-control':'no-store'}); res.end('Internal server error');}); });
  server.requestTimeout = 60 * 60 * 1000;
  server.listen(port, '0.0.0.0', () => console.log(`Recap listening on ${port}`));
} catch (error) {
  // Do not print SDK errors: they could contain credential material.
  const safe = /^(AZURE_STORAGE_CONNECTION_STRING is required|AZURE_STORAGE_CONTAINER is (required|invalid)|(?:PORT|MAX_UPLOAD_BYTES) must be .*|(?:GOOGLE_CLIENT_ID|GOOGLE_CLIENT_SECRET|RECAP_SESSION_SECRET|RECAP_ALLOWED_EMAIL|RECAP_PUBLIC_URL|RECAP_SESSION_DB) (?:is required|is invalid|must be at least 32 bytes))$/.test(error.message);
  console.error(safe ? error.message : 'Unable to initialize storage configuration');
  process.exitCode = 1;
}
