// ============ State ============
let rooms = [];
let ticketTypes = [];
let currentUser = null;
let token = localStorage.getItem('hp_token') || null;

const $ = (sel) => document.querySelector(sel);

// ============ API helper (attaches auth token) ============
async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { errors: ['Network error. Is the server running?'] } };
  }
}

// ============ Navbar / scroll / mobile menu ============
const navbar = $('#navbar');
window.addEventListener('scroll', () => navbar.classList.toggle('scrolled', window.scrollY > 40));

const navToggle = $('#navToggle');
const navLinks = $('#navLinks');
navToggle.addEventListener('click', () => navLinks.classList.toggle('open'));
navLinks.querySelectorAll('a').forEach(a =>
  a.addEventListener('click', () => navLinks.classList.remove('open'))
);

// ============ Modals (generic) ============
function openModalById(id) { $('#' + id).hidden = false; }
function closeModalById(id) { $('#' + id).hidden = true; }

document.querySelectorAll('[data-close]').forEach(btn =>
  btn.addEventListener('click', () => closeModalById(btn.dataset.close))
);
document.querySelectorAll('.modal').forEach(m =>
  m.addEventListener('click', e => { if (e.target === m) m.hidden = true; })
);

function showConfirm(title, text) {
  $('#modalTitle').textContent = title;
  $('#modalText').textContent = text;
  openModalById('modal');
}

function showAlert(box, messages, type) {
  box.hidden = false;
  box.className = `form-alert ${type}`;
  box.innerHTML = Array.isArray(messages)
    ? `<ul style="margin-left:18px">${messages.map(m => `<li>${m}</li>`).join('')}</ul>`
    : messages;
}

// ============ Auth UI state ============
function updateAuthUI() {
  const loginBtn = $('#loginBtn');
  const chip = $('#userChip');
  const note = $('#loginNote');

  if (currentUser) {
    loginBtn.hidden = true;
    chip.hidden = false;
    $('#userName').textContent = `👤 ${currentUser.name}`;
    note.hidden = true;
    $('#adminLink').hidden = currentUser.role !== 'admin';
  } else {
    loginBtn.hidden = false;
    chip.hidden = true;
    note.hidden = false;
    $('#adminLink').hidden = true;
  }
}

function setSession(newToken, user) {
  token = newToken;
  currentUser = user;
  if (token) localStorage.setItem('hp_token', token);
  else localStorage.removeItem('hp_token');
  updateAuthUI();
}

async function restoreSession() {
  if (!token) return updateAuthUI();
  const res = await api('/api/auth/me');
  if (res.ok) {
    currentUser = res.data.user;
    updateAuthUI();
  } else {
    setSession(null, null);
  }
}

// ---- Auth modal: tabs ----
document.querySelectorAll('.auth-tab').forEach(tab => {
  tab.addEventListener('click', () => {
    document.querySelectorAll('.auth-tab').forEach(t => t.classList.remove('active'));
    tab.classList.add('active');
    $('#loginForm').hidden = tab.dataset.tab !== 'login';
    $('#registerForm').hidden = tab.dataset.tab !== 'register';
  });
});

function switchAuthTab(name) {
  document.querySelector(`.auth-tab[data-tab="${name}"]`).click();
}

$('#loginBtn').addEventListener('click', () => { switchAuthTab('login'); openModalById('authModal'); });
$('#noteLoginLink').addEventListener('click', (e) => { e.preventDefault(); switchAuthTab('login'); openModalById('authModal'); });

// ---- Login submit ----
$('#loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const alertBox = $('#loginAlert');
  alertBox.hidden = true;

  const email = $('#loginEmail').value.trim();
  const password = $('#loginPassword').value;
  if (!email || !password) return showAlert(alertBox, 'Please enter your email and password.', 'error');

  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true; btn.textContent = 'Logging in…';
  const res = await api('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
  btn.disabled = false; btn.textContent = 'Login';

  if (!res.ok) return showAlert(alertBox, res.data.errors || ['Login failed.'], 'error');

  setSession(res.data.token, res.data.user);
  closeModalById('authModal');
  e.target.reset();
});

// ---- Register submit ----
$('#registerForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const alertBox = $('#registerAlert');
  alertBox.hidden = true;

  const name = $('#regName').value.trim();
  const email = $('#regEmail').value.trim();
  const password = $('#regPassword').value;

  const missing = [];
  if (name.length < 2) missing.push('full name');
  if (!email) missing.push('email');
  if (password.length < 6) missing.push('password (min 6 characters)');
  if (missing.length) return showAlert(alertBox, `Please provide: ${missing.join(', ')}.`, 'error');

  const btn = e.target.querySelector('button[type=submit]');
  btn.disabled = true; btn.textContent = 'Creating account…';
  const res = await api('/api/auth/register', { method: 'POST', body: JSON.stringify({ name, email, password }) });
  btn.disabled = false; btn.textContent = 'Create Account';

  if (!res.ok) return showAlert(alertBox, res.data.errors || ['Registration failed.'], 'error');

  setSession(res.data.token, res.data.user);
  closeModalById('authModal');
  showConfirm('Account Created', `Welcome to Hotel Plaza, ${res.data.user.name}! You are now logged in.`);
  e.target.reset();
});

// ---- Logout ----
$('#logoutBtn').addEventListener('click', async () => {
  await api('/api/auth/logout', { method: 'POST' });
  setSession(null, null);
});

// ---- My Account modal ----
$('#userName').addEventListener('click', loadAccount);

async function loadAccount() {
  openModalById('accountModal');
  const content = $('#accountContent');
  content.innerHTML = '<p class="loading">Loading…</p>';
  $('#accountTitle').textContent = `My Account — ${currentUser.name}`;

  const [bookingsRes, ticketsRes] = await Promise.all([
    api('/api/bookings'),
    api('/api/my/tickets')
  ]);

  const bookings = bookingsRes.ok ? bookingsRes.data : [];
  const tickets = ticketsRes.ok ? ticketsRes.data : [];

  const bookingRows = bookings.length
    ? bookings.map(b => `
        <div class="record">
          <div><strong>${b.roomName}</strong> · ${b.checkIn} → ${b.checkOut}</div>
          <div class="record-meta">${b.guests} guest(s) · ${b.nights} night(s) · $${b.totalPrice.toLocaleString()} · <span class="code">HP-${b.id}</span></div>
        </div>`).join('')
    : '<p class="empty">No room bookings yet.</p>';

  const ticketRows = tickets.length
    ? tickets.map(t => `
        <div class="record">
          <div><strong>${t.typeName}</strong> × ${t.quantity} · ${t.date}</div>
          <div class="record-meta">$${t.total.toLocaleString()} · <span class="code">${t.code}</span></div>
        </div>`).join('')
    : '<p class="empty">No tickets purchased yet.</p>';

  content.innerHTML = `
    <h4 class="account-sub">Room Bookings</h4>${bookingRows}
    <h4 class="account-sub">Casino &amp; Pool Tickets</h4>${ticketRows}
  `;
}

// ============ Rooms ============
async function loadRooms() {
  const grid = $('#roomsGrid');
  const res = await api('/api/rooms');
  if (!res.ok) {
    grid.innerHTML = '<p class="loading">Unable to load rooms. Please refresh the page.</p>';
    return;
  }
  rooms = res.data;

  grid.innerHTML = rooms.map(room => `
    <article class="room-card">
      <div class="room-banner banner-${room.name.toLowerCase().split(' ')[0]}">
        ${room.badge ? `<span class="badge">${room.badge}</span>` : ''}
        <h3>${room.name}</h3>
      </div>
      <div class="room-body">
        <p class="room-desc">${room.description}</p>
        <div class="room-meta">
          <span>&#128716; ${room.size}</span>
          <span>&#128101; Up to ${room.capacity} guests</span>
        </div>
        <ul class="features">${room.features.map(f => `<li>${f}</li>`).join('')}</ul>
        <div class="room-price">
          <div class="price">$${room.price}<small> / night</small></div>
          <a href="#booking" class="book-link" data-room="${room.id}">Book Now &rarr;</a>
        </div>
      </div>
    </article>
  `).join('');

  grid.querySelectorAll('.book-link').forEach(link => {
    link.addEventListener('click', () => {
      $('#roomId').value = link.dataset.room;
      updateEstimate();
    });
  });

  populateRoomSelect();
}

function populateRoomSelect() {
  $('#roomId').innerHTML =
    '<option value="">Select a room…</option>' +
    rooms.map(r => `<option value="${r.id}">${r.name} — $${r.price}/night</option>`).join('');
}

// ============ Tickets ============
async function loadTickets() {
  const grid = $('#ticketsGrid');
  const res = await api('/api/tickets');
  if (!res.ok) {
    grid.innerHTML = '<p class="loading">Unable to load tickets.</p>';
    return;
  }
  ticketTypes = res.data;

  grid.innerHTML = ticketTypes.map(t => `
    <article class="ticket-card">
      <div class="ticket-head">
        <span class="ticket-icon">${t.icon}</span>
        <h3>${t.name}</h3>
        <div class="price">$${t.price}<small> / person</small></div>
      </div>
      <p class="ticket-desc">${t.description}</p>
      <ul class="features">${t.perks.map(p => `<li>${p}</li>`).join('')}</ul>
      <div class="ticket-form">
        <div class="field">
          <label for="date-${t.id}">Visit Date</label>
          <input type="date" id="date-${t.id}" data-type="${t.id}" min="${todayStr()}" />
        </div>
        <div class="field">
          <label for="qty-${t.id}">Quantity</label>
          <select id="qty-${t.id}" data-type="${t.id}">
            ${[1,2,3,4,5,6,7,8,9,10].map(n => `<option value="${n}">${n} Ticket${n > 1 ? 's' : ''}</option>`).join('')}
          </select>
        </div>
        <button class="btn btn-gold btn-block buy-btn" data-type="${t.id}">Buy Tickets</button>
      </div>
    </article>
  `).join('');

  grid.querySelectorAll('.buy-btn').forEach(btn =>
    btn.addEventListener('click', () => purchaseTicket(btn.dataset.type))
  );
}

async function purchaseTicket(typeId) {
  if (!currentUser) {
    switchAuthTab('login');
    openModalById('authModal');
    return;
  }

  const date = $(`#date-${typeId}`).value;
  const quantity = Number($(`#qty-${typeId}`).value);

  if (!date) {
    showConfirm('Date Required', 'Please choose a visit date before purchasing.');
    return;
  }

  const type = ticketTypes.find(t => t.id === typeId);
  const btn = $(`.buy-btn[data-type="${typeId}"]`);
  btn.disabled = true; btn.textContent = 'Processing…';

  const res = await api('/api/tickets/purchase', {
    method: 'POST',
    body: JSON.stringify({ typeId, date, quantity })
  });

  btn.disabled = false; btn.textContent = 'Buy Tickets';

  if (!res.ok) {
    showConfirm('Purchase Failed', (res.data.errors || ['Something went wrong.']).join('\n'));
    return;
  }

  const p = res.data.purchase;
  showConfirm(
    `${p.typeName} Confirmed`,
    `Code: ${p.code}\n${p.quantity} ticket(s) for ${p.date}\nTotal paid: $${p.total.toLocaleString()}`
  );
}

// ============ Booking form ============
const form = $('#bookingForm');
const alertBox = $('#formAlert');
const estimateBox = $('#estimate');

const todayStr = () => new Date().toISOString().split('T')[0];
$('#checkIn').min = todayStr();
$('#checkOut').min = todayStr();

function nights() {
  const diff = Math.round((new Date($('#checkOut').value) - new Date($('#checkIn').value)) / 86400000);
  return isNaN(diff) ? 0 : diff;
}

function updateEstimate() {
  const room = rooms.find(r => r.id === Number($('#roomId').value));
  const n = nights();
  if (!room || n <= 0) { estimateBox.hidden = true; return; }
  estimateBox.hidden = false;
  estimateBox.innerHTML =
    `${room.name} &times; ${n} night${n > 1 ? 's' : ''} — ` +
    `Estimated total: <strong>$${(n * room.price).toLocaleString()}</strong>`;
}

['#roomId', '#checkIn', '#checkOut'].forEach(sel =>
  $(sel).addEventListener('change', updateEstimate)
);

form.addEventListener('submit', async (e) => {
  e.preventDefault();
  alertBox.hidden = true;

  // Login required
  if (!currentUser) {
    showAlert(alertBox, 'Please log in first to complete your booking.', 'error');
    switchAuthTab('login');
    openModalById('authModal');
    return;
  }

  const payload = {
    roomId: $('#roomId').value,
    checkIn: $('#checkIn').value,
    checkOut: $('#checkOut').value,
    guests: Number($('#guests').value)
  };

  const missing = [];
  if (!payload.roomId) missing.push('room type');
  if (!payload.checkIn) missing.push('check-in date');
  if (!payload.checkOut) missing.push('check-out date');
  if (missing.length) {
    showAlert(alertBox, `Please fill in: ${missing.join(', ')}.`, 'error');
    return;
  }

  const btn = $('#submitBtn');
  btn.disabled = true;
  btn.textContent = 'Processing…';

  const res = await api('/api/bookings', { method: 'POST', body: JSON.stringify(payload) });

  btn.disabled = false;
  btn.textContent = 'Confirm Reservation';

  if (!res.ok) {
    showAlert(alertBox, res.data.errors || ['Something went wrong. Please try again.'], 'error');
    return;
  }

  form.reset();
  estimateBox.hidden = true;
  showConfirm('Reservation Confirmed',
    `Confirmation code: ${res.data.confirmation}\n` +
    `${res.data.booking.roomName} · ${res.data.booking.checkIn} → ${res.data.booking.checkOut}\n` +
    `${res.data.booking.guests} guest(s) · ${res.data.booking.nights} night(s) · Total $${res.data.booking.totalPrice.toLocaleString()}`
  );
});

// ============ PWA: service worker + install prompt ============
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () =>
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  );
}

let installEvent = null;
const installBtn = $('#installBtn');

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  installEvent = e;
  if (!currentUser) installBtn.hidden = false; // don't crowd the navbar for logged-in users
});

installBtn.addEventListener('click', async () => {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice;
  installEvent = null;
  installBtn.hidden = true;
});

window.addEventListener('appinstalled', () => (installBtn.hidden = true));

// ============ Init ============
loadRooms();
loadTickets();
restoreSession();
