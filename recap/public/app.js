let theme = 'dark';
try { if (localStorage.getItem('recap-theme') === 'light') theme = 'light'; } catch {}
document.documentElement.dataset.theme = theme;

document.addEventListener('DOMContentLoaded', () => {
  const themeToggle = document.querySelector('#theme-toggle');
  themeToggle.setAttribute('aria-pressed', String(theme === 'light'));
  themeToggle.addEventListener('click', () => {
    theme = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = theme;
    themeToggle.setAttribute('aria-pressed', String(theme === 'light'));
    try { localStorage.setItem('recap-theme', theme); } catch {}
  });
  const form = document.querySelector('#upload');
  const fileInput = document.querySelector('#file');
  const button = form.querySelector('button');
  const status = document.querySelector('#status');
  const signin = document.querySelector('#signin');
  const signedIn = document.querySelector('#signed-in');
  const accountMenu = document.querySelector('#account-menu');
  const profileToggle = document.querySelector('#profile-toggle');
  const profilePanel = document.querySelector('#profile-panel');
  const profilePhoto = document.querySelector('#profile-photo');
  const profileFallback = document.querySelector('#profile-fallback');
  function clearPhoto() { profilePhoto.hidden = true; profileFallback.hidden = false; profilePhoto.removeAttribute('src'); }
  profilePhoto.addEventListener('error', clearPhoto);
  function showPhoto(value) {
    if (typeof value !== 'string' || value.length > 2048 || !/^https:\/\//i.test(value) || /[\s\\\u0000-\u001f\u007f]/.test(value) || value.split('/')[2].includes('@')) return;
    try {
      const image = new URL(value);
      if (image.protocol !== 'https:' || image.username || image.password || image.port || !/^(?:[a-z0-9-]+\.)*googleusercontent\.com$/i.test(image.hostname)) return;
      profilePhoto.src = image.href; profilePhoto.hidden = false; profileFallback.hidden = true;
    } catch {}
  }
  function setProfileOpen(open) { profilePanel.hidden = !open; profileToggle.setAttribute('aria-expanded', String(open)); }
  profileToggle.addEventListener('click', () => setProfileOpen(profilePanel.hidden));
  document.addEventListener('click', event => { if (!accountMenu.contains(event.target)) setProfileOpen(false); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape' && !profilePanel.hidden) { setProfileOpen(false); profileToggle.focus(); } });
  const transfers = document.querySelector('#transfers');
  let current = null;
  function meter(which, loaded, total) {
    const bar = document.querySelector(`#${which}-progress`);
    const text = document.querySelector(`#${which}-value`);
    if (!Number.isFinite(total) || total <= 0) { bar.removeAttribute('value'); text.textContent = 'Unknown'; return; }
    const value = Math.min(100, Math.max(0, loaded / total * 100));
    bar.value = value; text.textContent = `${Math.floor(value)}%`;
  }
  function goToSignIn() { if (current) current.abort(); window.location.replace('./sign-in'); }
  function checkSession() { return fetch('./api/session', {cache:'no-store'}).then(async response => {
    if (response.status === 401) { goToSignIn(); return; }
    if (response.ok) { const user = await response.json(); document.querySelector('#account').textContent = user.message; document.querySelector('#profile-name').textContent = typeof user.name === 'string' && user.name.trim() ? user.name : 'Account'; showPhoto(user.picture); signin.hidden = true; signedIn.hidden = false; accountMenu.hidden = false; }
  }).catch(() => { status.textContent = 'Unable to check sign-in status.'; }); }
  checkSession();
  setInterval(checkSession, 60000);
  window.addEventListener('pageshow', event => { if (event.persisted) checkSession(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') checkSession(); });
  document.querySelector('#logout').addEventListener('click', async () => {
    try {
      const response = await fetch('./auth/logout', {method:'POST'});
      if (!response.ok) throw new Error();
      if (current) current.abort();
      goToSignIn();
    } catch { status.textContent = 'Unable to sign out.'; }
  });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const file = fileInput.files[0];
    if (!file || current) return;
    const id = crypto.randomUUID();
    const xhr = new XMLHttpRequest(); current = xhr;
    let timer, pollController, stopped = false, missing = 0;
    function stopPolling() { stopped = true; clearTimeout(timer); if (pollController) pollController.abort(); }
    async function poll() {
      if (stopped) return;
      pollController = new AbortController();
      try {
        const response = await fetch(`./api/upload-status/${id}`, {cache:'no-store', signal:pollController.signal});
        if (response.status === 401) { stopPolling(); goToSignIn(); return; }
        if (response.ok) {
          missing = 0;
          const data = await response.json();
          if (stopped) return;
          meter('azure', data.loadedBytes, data.totalBytes);
          if (data.state === 'failed') status.textContent = 'Upload failed. Please try again.';
        } else if (response.status !== 404 || ++missing > 3) {
          document.querySelector('#azure-value').textContent = 'Unavailable';
          document.querySelector('#azure-progress').removeAttribute('value');
        }
      } catch (error) {
        if (!stopped) { document.querySelector('#azure-value').textContent = 'Unavailable'; document.querySelector('#azure-progress').removeAttribute('value'); }
      }
      if (!stopped) timer = setTimeout(poll, 500);
    }
    xhr.open('POST', './api/upload');
    xhr.setRequestHeader('X-File-Name', encodeURIComponent(file.name));
    xhr.setRequestHeader('X-Upload-Id', id);
    xhr.setRequestHeader('Content-Type', file.type || 'application/octet-stream');
    button.disabled = true; fileInput.disabled = true; transfers.hidden = false;
    meter('browser', 0, file.size); meter('azure', 0, file.size);
    status.textContent = 'Uploading…';
    xhr.upload.onprogress = e => meter('browser', e.loaded, e.lengthComputable ? e.total : 0);
    xhr.upload.onload = () => meter('browser', file.size, file.size);
    xhr.onload = () => {
      if (xhr.status === 401) { goToSignIn(); return; }
      let message = 'Upload failed. Please try again.';
      try { message = JSON.parse(xhr.responseText).message || message; } catch {}
      status.textContent = message;
      if (xhr.status === 201) { meter('azure', file.size, file.size); form.reset(); }
    };
    xhr.onerror = () => { status.textContent = 'Network error. The upload may have completed; check storage before retrying.'; };
    xhr.onabort = () => { status.textContent = 'Upload cancelled.'; };
    xhr.onloadend = () => { stopPolling(); current = null; button.disabled = false; fileInput.disabled = false; };
    xhr.send(file); poll();
  });
});
