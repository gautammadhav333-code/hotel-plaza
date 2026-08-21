const express = require('express');
const path = require('path');
const crypto = require('crypto');

const app = express();
const PORT = process.env.PORT || 3000;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// ==================== Data (in-memory) ====================
const rooms = [
  {
    id: 1,
    name: 'Standard Room',
    price: 120,
    size: '28 m²',
    capacity: 2,
    description: 'A comfortable retreat with a queen bed, work desk, and city view.',
    features: ['Free Wi-Fi', 'Smart TV', 'Air Conditioning', 'Mini Bar'],
    badge: null
  },
  {
    id: 2,
    name: 'Deluxe Room',
    price: 190,
    size: '38 m²',
    capacity: 3,
    description: 'Spacious elegance with a king bed, lounge area, and panoramic views.',
    features: ['Free Wi-Fi', 'Rain Shower', 'Nespresso Machine', 'Balcony'],
    badge: 'Most Popular'
  },
  {
    id: 3,
    name: 'Executive Suite',
    price: 320,
    size: '55 m²',
    capacity: 4,
    description: 'A refined suite with a separate living room, marble bath, and skyline views.',
    features: ['Free Wi-Fi', 'Living Room', 'Bathtub', 'Lounge Access'],
    badge: 'Luxury'
  }
];

const ticketTypes = [
  {
    id: 'casino',
    name: 'Casino Entry',
    price: 25,
    icon: '&#127183;',
    description: 'Feel the thrill at Plaza Casino — poker, roulette, blackjack and more.',
    perks: ['Welcome drink included', 'Open 4 PM – 4 AM', 'Guests 21+ only']
  },
  {
    id: 'pool',
    name: 'Swimming Pool Pass',
    price: 15,
    icon: '&#127946;',
    description: 'Full-day access to our heated infinity pool with skyline views.',
    perks: ['Towel & locker included', 'Poolside bar access', 'Open 7 AM – 10 PM']
  }
];

let users = [];            // { id, name, email, role, salt, passHash, createdAt }
let bookings = [];         // { id, userId, roomId, ... }
let ticketPurchases = [];  // { id, userId, typeId, date, quantity, total, code }
const sessions = new Map(); // token -> userId

let nextUserId = 1;
let nextBookingId = 1000;
let nextTicketId = 5000;

// Default admin account (created on every start)
function seedAdmin() {
  const email = 'admin@hotelplaza.com';
  if (users.some(u => u.email === email)) return;
  const { salt, hash } = hashPassword('admin123');
  users.push({
    id: nextUserId++,
    name: 'Hotel Admin',
    email,
    role: 'admin',
    salt,
    passHash: hash,
    createdAt: new Date().toISOString()
  });
}
seedAdmin();

// ==================== Helpers ====================
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, expectedHash) {
  const actual = crypto.scryptSync(password, salt, 64);
  return crypto.timingSafeEqual(Buffer.from(expectedHash, 'hex'), actual);
}

function publicUser(user) {
  return { id: user.id, name: user.name, email: user.email, role: user.role || 'guest' };
}

function isValidDate(str) {
  return typeof str === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(str) && !isNaN(Date.parse(str));
}

function isPast(dateStr) {
  return new Date(dateStr) < new Date(new Date().toDateString());
}

function nightsBetween(checkIn, checkOut) {
  return Math.round((new Date(checkOut) - new Date(checkIn)) / 86400000);
}

// Extracts bearer token, attaches req.user when valid
function requireAuth(req, res, next) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  const userId = token ? sessions.get(token) : null;
  const user = userId ? users.find(u => u.id === userId) : null;
  if (!user) return res.status(401).json({ errors: ['Please log in to continue.'] });
  req.user = user;
  req.token = token;
  next();
}

function requireAdmin(req, res, next) {
  if (req.user.role !== 'admin') {
    return res.status(403).json({ errors: ['Admin access required.'] });
  }
  next();
}

// ==================== Auth Routes ====================
app.post('/api/auth/register', (req, res) => {
  const { name, email, password } = req.body;

  const errors = [];
  if (!name || String(name).trim().length < 2) errors.push('Please provide your full name.');
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push('Please provide a valid email address.');
  if (!password || String(password).length < 6) errors.push('Password must be at least 6 characters.');
  if (errors.length) return res.status(400).json({ errors });

  const normalizedEmail = String(email).trim().toLowerCase();
  if (users.some(u => u.email === normalizedEmail)) {
    return res.status(409).json({ errors: ['An account with this email already exists. Please log in.'] });
  }

  const { salt, hash } = hashPassword(String(password));
  const user = {
    id: nextUserId++,
    name: String(name).trim(),
    email: normalizedEmail,
    role: 'guest',
    salt,
    passHash: hash,
    createdAt: new Date().toISOString()
  };
  users.push(user);

  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, user.id);

  res.status(201).json({ message: 'Account created!', token, user: publicUser(user) });
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;

  if (!email || !password) {
    return res.status(400).json({ errors: ['Email and password are required.'] });
  }

  const user = users.find(u => u.email === String(email).trim().toLowerCase());
  if (!user || !verifyPassword(String(password), user.salt, user.passHash)) {
    return res.status(401).json({ errors: ['Invalid email or password.'] });
  }

  const token = crypto.randomBytes(32).toString('hex');
  sessions.set(token, user.id);

  res.json({ message: `Welcome back, ${user.name}!`, token, user: publicUser(user) });
});

app.post('/api/auth/logout', requireAuth, (req, res) => {
  sessions.delete(req.token);
  res.json({ message: 'Logged out.' });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: publicUser(req.user) });
});

// ==================== Rooms & Bookings ====================
app.get('/api/rooms', (req, res) => {
  res.json(rooms);
});

app.get('/api/bookings', requireAuth, (req, res) => {
  res.json(bookings.filter(b => b.userId === req.user.id));
});

app.post('/api/bookings', requireAuth, (req, res) => {
  const { roomId, checkIn, checkOut, guests } = req.body;

  const errors = [];
  if (!isValidDate(checkIn)) errors.push('Check-in date is invalid.');
  if (!isValidDate(checkOut)) errors.push('Check-out date is invalid.');

  const room = rooms.find(r => r.id === Number(roomId));
  if (!room) errors.push('Selected room does not exist.');
  if (errors.length) return res.status(400).json({ errors });

  const nights = nightsBetween(checkIn, checkOut);
  if (nights <= 0) return res.status(400).json({ errors: ['Check-out must be after check-in.'] });
  if (nights > 30) return res.status(400).json({ errors: ['Stays are limited to 30 nights.'] });
  if (isPast(checkIn)) return res.status(400).json({ errors: ['Check-in cannot be in the past.'] });

  const guestCount = Number(guests);
  if (!Number.isInteger(guestCount) || guestCount < 1 || guestCount > room.capacity) {
    return res.status(400).json({ errors: [`This room accommodates up to ${room.capacity} guests.`] });
  }

  const overlap = bookings.some(b =>
    b.roomId === room.id &&
    checkIn < b.checkOut && checkOut > b.checkIn
  );
  if (overlap) {
    return res.status(409).json({ errors: ['Those dates are already booked for this room. Please choose different dates.'] });
  }

  const booking = {
    id: ++nextBookingId,
    userId: req.user.id,
    guestName: req.user.name,
    email: req.user.email,
    roomId: room.id,
    roomName: room.name,
    checkIn,
    checkOut,
    guests: guestCount,
    nights,
    totalPrice: nights * room.price,
    createdAt: new Date().toISOString()
  };

  bookings.push(booking);
  res.status(201).json({
    message: 'Booking confirmed!',
    booking,
    confirmation: `HP-${booking.id}`
  });
});

app.delete('/api/bookings/:id', requireAuth, (req, res) => {
  const id = Number(req.params.id);
  const idx = bookings.findIndex(b =>
    b.id === id && (b.userId === req.user.id || req.user.role === 'admin')
  );
  if (idx === -1) return res.status(404).json({ errors: ['Booking not found.'] });
  bookings.splice(idx, 1);
  res.json({ message: 'Booking cancelled.' });
});

// ==================== Admin Panel API ====================
app.get('/api/admin/stats', requireAuth, requireAdmin, (req, res) => {
  const roomRevenue = bookings.reduce((sum, b) => sum + b.totalPrice, 0);
  const ticketRevenue = ticketPurchases.reduce((sum, t) => sum + t.total, 0);
  const ticketsSold = ticketPurchases.reduce((sum, t) => sum + t.quantity, 0);
  res.json({
    totalUsers: users.length,
    totalBookings: bookings.length,
    roomRevenue,
    ticketsSold,
    ticketRevenue,
    totalRevenue: roomRevenue + ticketRevenue
  });
});

app.get('/api/admin/users', requireAuth, requireAdmin, (req, res) => {
  res.json(users.map(publicUser).map(u => ({
    ...u,
    bookings: bookings.filter(b => b.userId === u.id).length,
    tickets: ticketPurchases.filter(t => t.userId === u.id).length
  })));
});

app.get('/api/admin/bookings', requireAuth, requireAdmin, (req, res) => {
  res.json(bookings);
});

app.get('/api/admin/tickets', requireAuth, requireAdmin, (req, res) => {
  res.json(ticketPurchases.map(t => {
    const buyer = users.find(u => u.id === t.userId);
    return { ...t, userName: buyer ? buyer.name : 'Unknown' };
  }));
});

// ==================== Tickets (Casino & Pool) ====================
app.get('/api/tickets', (req, res) => {
  res.json(ticketTypes);
});

app.post('/api/tickets/purchase', requireAuth, (req, res) => {
  const { typeId, date, quantity } = req.body;

  const type = ticketTypes.find(t => t.id === typeId);
  if (!type) return res.status(400).json({ errors: ['Unknown ticket type.'] });

  if (!isValidDate(date)) return res.status(400).json({ errors: ['Please choose a valid visit date.'] });
  if (isPast(date)) return res.status(400).json({ errors: ['Visit date cannot be in the past.'] });

  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty < 1 || qty > 10) {
    return res.status(400).json({ errors: ['Quantity must be between 1 and 10 tickets.'] });
  }

  const purchase = {
    id: ++nextTicketId,
    userId: req.user.id,
    typeId: type.id,
    typeName: type.name,
    unitPrice: type.price,
    date,
    quantity: qty,
    total: qty * type.price,
    code: `TKT-${nextTicketId}`,
    purchasedAt: new Date().toISOString()
  };

  ticketPurchases.push(purchase);
  res.status(201).json({
    message: `${qty} × ${type.name} confirmed!`,
    purchase
  });
});

app.get('/api/my/tickets', requireAuth, (req, res) => {
  res.json(ticketPurchases.filter(t => t.userId === req.user.id));
});

// ==================== Fallback ====================
app.use((req, res) => {
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ errors: ['Endpoint not found.'] });
  }
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Hotel Plaza running at http://localhost:${PORT}`);
});
