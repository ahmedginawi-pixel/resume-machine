const f = document.getElementById('f'), e = document.getElementById('e');
f.addEventListener('submit', async (ev) => {
  ev.preventDefault(); e.textContent = '';
  try {
    const r = await fetch('/api/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ passcode: document.getElementById('p').value.trim() }) });
    if (r.ok) return location.replace('/');
    e.textContent = (await r.json()).error;
  } catch { e.textContent = 'No connection. Try again.'; }
});
