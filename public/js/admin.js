// ============ State ============
let token = localStorage.getItem('hp_token') || null;
let admin = null;

const $ = (sel) => document.querySelector(sel);

async function api(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) };
  if (token) headers.Authorization = `Bearer ${token}`;
  try {
    const res = await fetch(path, { ...options, headers });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { errors: ['Network error.'] } };
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, c =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])
);

// ============ Gate / boot ============
async function boot() {
  if (!token) return showLogin();
  const res = await api('/api/auth/me');
  if (res.ok && res.data.user.role === 'admin') {
    admin = res.data.user;
    showPanel();
  } else {
    if (res.ok) localStorage.removeItem('hp_token'); // logged in but not admin
    token = null;
    showLogin();
  }
}

function showLogin() {
  $('#adminLogin').hidden = false;
  $('#adminPanel').hidden = true;
}

function showPanel() {
  $('#adminLogin').hidden = true;
  $('#adminPanel').hidden = false;
  loadAll();
}

// ============ Admin login ============
$('#adminLoginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const alertBox = $('#adminAlert');
  alertBox.hidden = true;

  const res = await api('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({
      email: $('#adminEmail').value.trim(),
      password: $('#adminPassword').value
    })
  });

  if (!res.ok || res.data.user.role !== 'admin') {
    alertBox.hidden = false;
    alertBox.className = 'form-alert error';
    alertBox.textContent = res.ok
      ? 'This account does not have admin access.'
      : (res.data.errors || ['Login failed.']).join(' ');
    return;
  }

  token = res.data.token;
  admin = res.data.user;
  localStorage.setItem('hp_token', token);
  e.target.reset();
  showPanel();
});

$('#adminLogout').addEventListener('click', () => {
  api('/api/auth/logout', { method: 'POST' });
  localStorage.removeItem('hp_token');
  token = null;
  admin = null;
  showLogin();
});

// ============ Data loading ============
async function loadAll() {
  const [stats, bookings, tickets, users] = await Promise.all([
    api('/api/admin/stats'),
    api('/api/admin/bookings'),
    api('/api/admin/tickets'),
    api('/api/admin/users')
  ]);

  if (stats.status === 401 || stats.status === 403) {
    localStorage.removeItem('hp_token');
    token = null;
    return showLogin();
  }

  renderStats(stats.data);
  renderBookings(bookings.data);
  renderTickets(tickets.data);
  renderUsers(users.data);
}

function renderStats(s) {
  const cards = [
    ['Total Revenue', `$${s.totalRevenue.toLocaleString()}`],
    ['Room Revenue', `$${s.roomRevenue.toLocaleString()}`],
    ['Ticket Revenue', `$${s.ticketRevenue.toLocaleString()}`],
    ['Bookings', s.totalBookings],
    ['Tickets Sold', s.ticketsSold],
    ['Registered Users', s.totalUsers]
  ];
  $('#statsGrid').innerHTML = cards.map(([label, value]) => `
    <div class="stat-card">
      <span class="stat-value">${value}</span>
      <small>${label}</small>
    </div>
  `).join('');
}

function renderBookings(list) {
  const tbody = $('#bookingsTable tbody');
  document.querySelector('[data-empty-for="bookingsTable"]').hidden = list.length > 0;
  tbody.innerHTML = list.map(b => `
    <tr>
      <td>HP-${b.id}</td>
      <td>${esc(b.guestName)}</td>
      <td>${esc(b.email)}</td>
      <td>${esc(b.roomName)}</td>
      <td>${b.checkIn} &rarr; ${b.checkOut}</td>
      <td>${b.guests}</td>
      <td>$${b.totalPrice.toLocaleString()}</td>
      <td><button class="table-btn danger" data-cancel="${b.id}">Cancel</button></td>
    </tr>
  `).join('');

  tbody.querySelectorAll('[data-cancel]').forEach(btn =>
    btn.addEventListener('click', async () => {
      if (!confirm(`Cancel booking HP-${btn.dataset.cancel}?`)) return;
      const res = await api(`/api/bookings/${btn.dataset.cancel}`, { method: 'DELETE' });
      if (res.ok) loadAll();
    })
  );
}

function renderTickets(list) {
  const tbody = $('#ticketsTable tbody');
  document.querySelector('[data-empty-for="ticketsTable"]').hidden = list.length > 0;
  tbody.innerHTML = list.map(t => `
    <tr>
      <td><span class="code">${t.code}</span></td>
      <td>${esc(t.typeName)}</td>
      <td>${t.date}</td>
      <td>${t.quantity}</td>
      <td>$${t.total.toLocaleString()}</td>
      <td>${esc(t.userName || '')}</td>
    </tr>
  `).join('');
}

function renderUsers(list) {
  const tbody = $('#usersTable tbody');
  tbody.innerHTML = list.map(u => `
    <tr>
      <td>#${u.id}</td>
      <td>${esc(u.name)}${u.role === 'admin' ? ' <span class="role-tag">admin</span>' : ''}</td>
      <td>${esc(u.email)}</td>
      <td>${esc(u.role)}</td>
      <td>${u.bookings}</td>
      <td>${u.tickets}</td>
    </tr>
  `).join('');
}

boot();
