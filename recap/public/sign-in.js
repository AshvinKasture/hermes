let theme = 'dark';
try { if (localStorage.getItem('recap-theme') === 'light') theme = 'light'; } catch {}
const toggle = document.querySelector('#theme-toggle');
function render() {
  document.documentElement.dataset.theme = theme;
  toggle.setAttribute('aria-pressed', String(theme === 'light'));
  toggle.querySelector('span').textContent = theme === 'light' ? 'Dark mode' : 'Light mode';
}
render();
toggle.addEventListener('click', () => { theme = theme === 'dark' ? 'light' : 'dark'; render(); try { localStorage.setItem('recap-theme', theme); } catch {} });
