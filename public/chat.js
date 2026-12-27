const id = new URLSearchParams(location.search).get('c');
const logBox = document.getElementById('log');
const input = document.getElementById('text');
let shown = '';

// textContent only: message text can never become HTML.
function draw(messages) {
  const signature = `${messages.length}:${messages.at(-1)?.at}`;
  if (signature === shown) return;
  shown = signature;
  logBox.replaceChildren(...messages.map((m) => {
    const div = document.createElement('div');
    div.className = `bubble ${m.from}`;
    div.textContent = m.text;
    return div;
  }));
  logBox.scrollTop = logBox.scrollHeight;
}

async function refresh() {
  const res = await fetch(`/api/chat/${encodeURIComponent(id)}`);
  if (!res.ok) {
    logBox.textContent = 'This chat was not found.';
    return;
  }
  const data = await res.json();
  document.getElementById('title').textContent = `${data.brand} delivery`;
  draw(data.messages);
}

document.getElementById('composer').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  input.value = '';
  const res = await fetch(`/api/chat/${encodeURIComponent(id)}/messages`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!res.ok) input.value = text; // let the customer try again
  await refresh();
});

if (id) {
  refresh();
  setInterval(refresh, 4000); // picks up reminders and messages from the ops team
} else {
  logBox.textContent = 'Start a demo from the home page.';
}
