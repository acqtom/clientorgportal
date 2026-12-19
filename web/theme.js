// Runs before the page is drawn, so dark mode doesn't flash white.
try { document.documentElement.dataset.theme = JSON.parse(localStorage.getItem('pc:theme')) || 'light'; } catch {}
