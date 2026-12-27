const $ = (id) => document.getElementById(id);
const WORDS = {
  CUSTOMER_NOT_REACHABLE: 'Could not reach', ADDRESS_ISSUE: 'Address problem', COD_NOT_READY: 'Cash not ready',
  CUSTOMER_REFUSED: 'Refused', FUTURE_DELIVERY_REQUESTED: 'Wants it later',
  OPEN: 'Waiting for customer', CONFIRMING: 'Waiting for yes', RESOLVED: 'Done', HANDOFF: 'Needs a person',
  HUMAN: 'Team is replying', CLOSED: 'Closed', OPTED_OUT: 'Said STOP',
  reattempt: 'New delivery day', address: 'Address fixed', prepaid: 'Paying online', rto: 'Return',
  opt_out: 'Opted out', no_reply: 'No reply', abuse: 'Abusive, closed',
  en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil',
};
const plain = (code) => WORDS[code] || code;
let password = sessionStorage.getItem('ops_password') || '';
let selected = null;

async function api(path, options = {}) {
  const res = await fetch(`/api/ops${path}`, {
    ...options,
    headers: { Authorization: `Bearer ${password}`, 'Content-Type': 'application/json' },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Error ${res.status}`);
  return data;
}

const el = (tag, text, className) => {
  const node = document.createElement(tag);
  node.textContent = text ?? '';
  if (className) node.className = className;
  return node;
};

async function loadMetrics() {
  const m = await api('/metrics');
  const cards = [
    ['Customers messaged', m.contacted], ['Replied', m.replied], ['Finished', m.resolved],
    ['Deliveries saved', `${m.rescued} (${m.rescuedPercent}%)`], ['Typical time to finish', `${m.medianMinutesToResolve} min`],
    ['Cost per saved delivery', `₹${m.costPerRescueInr}`],
  ];
  $('metrics').replaceChildren(...cards.map(([label, value]) => {
    const card = el('div', '', 'card metric');
    card.append(el('span', label, 'muted'), el('b', String(value)));
    return card;
  }));
}

async function loadList() {
  const query = new URLSearchParams(new FormData($('filters'))).toString();
  const { data } = await api(`/conversations?${query}`);
  $('rows').replaceChildren(...data.map((c) => {
    const row = document.createElement('tr');
    row.tabIndex = 0;
    if (c.id === selected) row.className = 'selected';
    const state = el('td');
    state.append(el('span', plain(c.state), `badge ${c.state}`));
    row.append(el('td', c.awb), el('td', c.brand), el('td', plain(c.reason)), el('td', plain(c.language)), state, el('td', c.outcome ? plain(c.outcome) : '-'));
    const open = () => { selected = c.id; $('dShipment').textContent = ''; refresh(); };
    row.addEventListener('click', open);
    row.addEventListener('keydown', (e) => { if (e.key === 'Enter') open(); });
    return row;
  }));
  if (!data.length) $('rows').append(el('tr', 'No conversations yet.'));
}

async function loadDetail() {
  if (!selected) return;
  const c = await api(`/conversations/${selected}`);
  $('detail').hidden = false;
  $('dTitle').textContent = `${c.awb} - ${c.brand}`;
  $('dMeta').textContent = `${c.customerName}, phone ${c.phoneMasked}, ${c.city} | ${plain(c.state)} | COD ₹${c.amount}`;
  $('dChat').replaceChildren(...c.messages.map((m) => el('div', m.text, `bubble ${m.from}`)));
  $('dChat').scrollTop = $('dChat').scrollHeight;
  $('dTimeline').replaceChildren(...c.timeline.map((t) => el('li', `${new Date(t.at).toLocaleString()} - ${t.type} ${t.detail}`)));
  const human = c.state === 'HUMAN';
  $('replyText').disabled = !human;
  $('send').disabled = !human;
  $('release').hidden = !human;
  $('takeover').hidden = human || c.state === 'OPTED_OUT';
}

async function refresh() {
  await Promise.all([loadMetrics(), loadList(), loadDetail()]);
}

// Run an action and show any error to the user.
async function act(work) {
  $('notice').textContent = '';
  try {
    await work();
    await refresh();
  } catch (error) {
    $('notice').textContent = error.message;
  }
}

async function signIn() {
  await api('/metrics'); // fails when the password is wrong
  sessionStorage.setItem('ops_password', password);
  $('login').hidden = true;
  $('app').hidden = false;
  $('sync').hidden = false;
  await fetch('/api/cron/tick'); // send any due reminders
  await refresh();
  setInterval(() => refresh().catch(() => {}), 8000);
}

$('login').addEventListener('submit', (e) => {
  e.preventDefault();
  password = $('password').value;
  signIn().catch((error) => { $('loginError').textContent = error.message; });
});
$('filters').addEventListener('input', () => act(async () => {}));
$('filters').addEventListener('submit', (e) => e.preventDefault());
$('takeover').addEventListener('click', () => act(() => api(`/conversations/${selected}/takeover`, { method: 'POST' })));
$('release').addEventListener('click', () => act(() => api(`/conversations/${selected}/release`, { method: 'POST' })));
$('reply').addEventListener('submit', (e) => {
  e.preventDefault();
  act(async () => {
    await api(`/conversations/${selected}/messages`, { method: 'POST', body: { text: $('replyText').value } });
    $('replyText').value = '';
  });
});
$('shipment').addEventListener('click', () => act(async () => {
  $('dShipment').textContent = JSON.stringify(await api(`/conversations/${selected}/shipment`), null, 2);
}));
$('sync').addEventListener('click', () => act(async () => {
  const result = await api('/sync', { method: 'POST', body: {} });
  $('notice').textContent = `Started ${result.started} new conversations (${result.total} open NDRs in TMS).`;
}));

const brandValues = () => {
  const data = new FormData($('brandForm'));
  return { tone: data.get('tone'), actions: data.getAll('actions'), languages: data.getAll('languages') };
};
const brandName = () => encodeURIComponent($('brandForm').elements.brand.value.trim());
$('brandLoad').addEventListener('click', () => act(async () => {
  const config = await api(`/brands/${brandName()}`);
  $('brandForm').elements.tone.value = config.tone;
  for (const box of $('brandForm').querySelectorAll('input[type=checkbox]')) box.checked = config[box.name].includes(box.value);
}));
$('brandForm').addEventListener('submit', (e) => {
  e.preventDefault();
  act(async () => {
    await api(`/brands/${brandName()}`, { method: 'PUT', body: brandValues() });
    $('notice').textContent = 'Saved.';
  });
});

if (password) signIn().catch(() => sessionStorage.removeItem('ops_password'));
