const form = document.getElementById('demo');
const status = document.getElementById('status');

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  const button = form.querySelector('button');
  button.disabled = true;
  status.textContent = 'Creating the shipment...';
  try {
    const res = await fetch('/api/demo/start', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(Object.fromEntries(new FormData(form))),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error);
    location.href = `chat.html?c=${encodeURIComponent(data.conversation_id)}`;
  } catch (error) {
    status.textContent = `Could not start: ${error.message}`;
    button.disabled = false;
  }
});
