# Recap

Recap streams one meeting recording to an existing private Azure Blob Storage container. It does not transcribe or summarize. The server assigns a random blob name and uses the Azure SDK with bounded buffers; Azure credentials never go to the browser.

## Authentication and configuration

Google sign-in is required for uploads. Only the configured, Google-verified email is authorized. Sessions are separate from other applications, last seven days and are stored server-side in SQLite; logout revokes the session. Cookies are HttpOnly, Secure, SameSite=Lax and scoped to the configured public path. State-changing requests require an exact Origin match. OAuth state is random, browser-bound, short-lived and single-use. Login and callback requests share a global limit of 30 per minute per process; exceeding it returns 429. This deliberately does not trust client-supplied forwarded headers or treat the Docker peer as an individual client. A flood can temporarily prevent legitimate sign-in; use a separately configured, trusted edge/WAF for per-client limits and network-level DoS protection.

Create a Google OAuth **web application** client and register the exact redirect URI `https://YOUR-HOST/recap/auth/google/callback` (substitute your actual host). The backend receives `/auth/google/callback` after Caddy strips `/recap`. Set these variables via your secret manager; do not commit credentials:

- `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` — OAuth client credentials.
- `RECAP_SESSION_SECRET` — a unique, cryptographically random secret of at least 32 bytes; keep it stable across restarts. Changing it invalidates cookies.
- `RECAP_ALLOWED_EMAIL` — the one authorized Google account email.
- `RECAP_PUBLIC_URL` — external HTTPS base URL ending in `/`, e.g. `https://YOUR-HOST/recap/`. No query or fragment.
- `RECAP_SESSION_DB` — writable persistent SQLite path (Compose sets `/data/sessions.sqlite` in its named volume). Protect this directory and back it up appropriately. Losing it signs users out. Changing the allowed email invalidates earlier sessions.
- `AZURE_STORAGE_CONNECTION_STRING` and `AZURE_STORAGE_CONTAINER` — storage credentials and existing container.
- `MAX_UPLOAD_BYTES` — optional positive integer, default `2147483648`; `PORT` — optional, default `9122`.

The service fails to start if required settings are missing or invalid. HTTPS is required; localhost HTTP cannot use the Secure cookies. Use Node.js 22.13 or newer. Run `npm ci`, `npm test`, then `npm start`. Tests use fake storage and a mocked Google provider; they do not prove live Google or Azure connectivity. For Docker, inject the variables externally and run `docker compose --env-file /dev/null up --build`. Docker administrators can inspect container environment variables. The service binds only `127.0.0.1:9122` and persists sessions in a named volume.

## Browser regression tests

`npm test` includes a Chromium profile-photo layout test. It uses a local mock session and image, never real credentials. Install Chromium or set `CHROME_BIN` to its executable; the test reports a skip if no browser is found. Run it alone with `node --test test/photo-browser.test.js`.

## Reverse proxy

Adapt the following inside the existing HTTPS Caddy site; no proxy configuration is changed by this project:

```caddy
redir /recap /recap/ 308
handle_path /recap/* {
    reverse_proxy 127.0.0.1:9122
}
```

The trailing slash is required for relative assets, login, callback and API routes; do not expose the backend directly. Configure Caddy to avoid logging OAuth callback query strings (which contain short-lived authorization codes), protect logs, and review route ordering, request size and timeout settings. Validate the full flow with the real HTTPS hostname and registered Google callback before production use. Sessions and rate limits are not shared across replicas unless configured appropriately; this setup is intended for one instance.

## Upload limits and data handling

Create the Azure container separately, disable anonymous access, and use blob-write permissions. Recordings may be sensitive: establish retention, access and consent policies. The extension allowlist is not malware scanning and media type is not verified. `Content-Length` is required. Per authenticated email, uploads are limited to two concurrent streams and, in a one-hour fixed window beginning with the first accepted attempt, 20 attempts and a total declared size of four times `MAX_UPLOAD_BYTES` (8 GiB by default). The full declared size is charged even if an upload fails or is interrupted; rejected validation or concurrency checks are not charged. Exceeding these limits returns 429. Counters reset on process restart, are not shared between instances, and fixed windows can allow bursts across boundaries. Limits do not protect against network saturation or unauthenticated connection floods. The proxy must permit the configured size and a timeout long enough for uploads; the server request timeout is one hour. Failed uploads are not committed as completed blobs by the app, though Azure may retain uncommitted blocks temporarily. There is no resume, listing, deletion or retry.
