const id = new URLSearchParams(location.search).get('c');
const logBox = document.getElementById('log');
const input = document.getElementById('text');
let shown = '';
let heard = null; // how many messages we have already read aloud

// Voice (browser only, not a phone call): read new replies aloud.
function speakNew(messages) {
  const fresh = heard === null ? [] : messages.slice(heard);
  heard = messages.length;
  if (!document.getElementById('speak').checked) return;
  for (const m of fresh) {
    if (m.from === 'customer') continue;
    const speech = new SpeechSynthesisUtterance(m.text.replace(/https?:\/\/\S+/g, 'the link'));
    speech.lang = /[\u0B80-\u0BFF]/.test(m.text) ? 'ta-IN' : /[\u0900-\u097F]/.test(m.text) ? 'hi-IN' : 'en-IN';
    speechSynthesis.speak(speech);
  }
}
if ('speechSynthesis' in window) document.getElementById('speakBox').hidden = false;

// Speak instead of typing. The words appear in the box so the customer can check them first.
const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition;
if (Recognition) {
  const mic = document.getElementById('mic');
  mic.hidden = false;
  document.getElementById('micBox').hidden = false;
  mic.addEventListener('click', () => {
    const listener = new Recognition();
    listener.lang = document.getElementById('micLang').value;
    listener.onresult = (e) => { input.value = e.results[0][0].transcript; input.focus(); };
    listener.onend = () => { mic.disabled = false; };
    mic.disabled = true;
    listener.start();
  });
}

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
  speakNew(data.messages);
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
