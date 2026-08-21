import crypto from 'node:crypto';
import { getStore } from '@netlify/blobs';

// ==================== Helpers ====================
const json = (data, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { 'content-type': 'application/json' }
  });

const SECRET = process.env.HP_SECRET || 'hotel-plaza-demo-secret-change-me';

const hashPassword = (password, salt = crypto.randomBytes(16).toString('hex')) => ({
  salt,
  hash: crypto.scryptSync(password, salt, 64).toString('hex')
});

const verifyPassword = (password, salt, expected) =>
  crypto.timingSafeEqual(Buffer.from(expected, 'hex'), crypto.scryptSync(password, salt, 64));

const sign = (payload) =>
  crypto.createHmac('sha256', SECRET).update(payload).digest('base64url');

function makeToken(userId) {
  const payload = Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + 7 * 86400000 })).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(token) {
  if (!token) return null;
  const [payload, sig] = token.split('.');
  if (!payload || !sig || sign(payload) !== sig) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString());
    return data.exp > Date.now() ? data : null;
  } catch {
    return null;
  }
}

const isValidDate = (s) => typeof s === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s) && !isNaN(Date.parse(s));
const isPast = (s) => new Date(s) < new Date(new Date().toDateString());

// ==================== Data (Netlify Blobs) ====================
async function getDB() {
  const store = getStore('hotel-plaza');
  const db = (await store.get('db', { type: 'json' })) || {
    users: [],
    bookings: [],
    ticketPurchases: [],
    nextUserId: 1,
    nextBookingId: 1000,
    nextTicketId: 5000
  };

  // Seed default admin
  if (!db.users.some(u => u.email === 'admin@hotelplaza.com')) {
    const { salt, hash } = hashPassword('admin123');
    db.users.push({
      id: db.nextUserId++,
      name: 'Hotel Admin',
      email: 'admin@hotelplaza.com',
      role: 'admin',
      salt,
      passHash: hash,
      createdAt: new Date().toISOString()
    });
    await store.setJSON('db', db);
  }
  return { store, db };
}

const saveDB = (store, db) => store.setJSON('db', db);

const publicUser = (u) => ({ id: u.id, name: u.name, email: u.email, role: u.role || 'guest' });

// ==================== Static data ====================
const rooms = [
  { id: 1, name: 'Standard Room', price: 120, size: '28 m²', capacity: 2,
    description: 'A comfortable retreat with a queen bed, work desk, and city view.',
    features: ['Free Wi-Fi', 'Smart TV', 'Air Conditioning', 'Mini Bar'], badge: null },
  { id: 2, name: 'Deluxe Room', price: 190, size: '38 m²', capacity: 3,
    description: 'Spacious elegance with a king bed, lounge area, and panoramic views.',
    features: ['Free Wi-Fi', 'Rain Shower', 'Nespresso Machine', 'Balcony'], badge: 'Most Popular' },
  { id: 3, name: 'Executive Suite', price: 320, size: '55 m²', capacity: 4,
    description: 'A refined suite with a separate living room, marble bath, and skyline views.',
    features: ['Free Wi-Fi', 'Living Room', 'Bathtub', 'Lounge Access'], badge: 'Luxury' }
];

const ticketTypes = [
  { id: 'casino', name: 'Casino Entry', price: 25, icon: '&#127183;',
    description: 'Feel the thrill at Plaza Casino — poker, roulette, blackjack and more.',
    perks: ['Welcome drink included', 'Open 4 PM – 4 AM', 'Guests 21+ only'] },
  { id: 'pool', name: 'Swimming Pool Pass', price: 15, icon: '&#127946;',
    description: 'Full-day access to our heated infinity pool with skyline views.',
    perks: ['Towel & locker included', 'Poolside bar access', 'Open 7 AM – 10 PM'] }
];

// ==================== Handler ====================
export default async (req) => {
  const url = new URL(req.url);
  const path = url.pathname.replace(/^\/api\/?/, '').replace(/\/$/, '');
  const method = req.method;

  let body = {};
  if (method === 'POST') {
    try { body = await req.json(); } catch {}
  }

  const { store, db } = await getDB();

  const authUser = () => {
    const header = req.headers.get('authorization') || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    const data = readToken(token);
    return data ? db.users.find(u => u.id === data.uid) : null;
  };

  // ---------- Auth ----------
  if (path === 'auth/register' && method === 'POST') {
    const errors = [];
    if (!body.name || String(body.name).trim().length < 2) errors.push('Please provide your full name.');
    if (!body.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(body.email)) errors.push('Please provide a valid email address.');
    if (!body.password || String(body.password).length < 6) errors.push('Password must be at least 6 characters.');
    if (errors.length) return json({ errors }, 400);

    const email = String(body.email).trim().toLowerCase();
    if (db.users.some(u => u.email === email)) return json({ errors: ['An account with this email already exists. Please log in.'] }, 409);

    const { salt, hash } = hashPassword(String(body.password));
    const user = { id: db.nextUserId++, name: String(body.name).trim(), email, role: 'guest', salt, passHash: hash, createdAt: new Date().toISOString() };
    db.users.push(user);
    await saveDB(store, db);
    return json({ message: 'Account created!', token: makeToken(user.id), user: publicUser(user) }, 201);
  }

  if (path === 'auth/login' && method === 'POST') {
    if (!body.email || !body.password) return json({ errors: ['Email and password are required.'] }, 400);
    const user = db.users.find(u => u.email === String(body.email).trim().toLowerCase());
    if (!user || !verifyPassword(String(body.password), user.salt, user.passHash)) {
      return json({ errors: ['Invalid email or password.'] }, 401);
    }
    return json({ message: `Welcome back, ${user.name}!`, token: makeToken(user.id), user: publicUser(user) });
  }

  if (path === 'auth/logout' && method === 'POST') {
    return json({ message: 'Logged out.' });
  }

  // ---------- Public data ----------
  if (path === 'rooms' && method === 'GET') return json(rooms);
  if (path === 'tickets' && method === 'GET') return json(ticketTypes);

  // ---------- Protected ----------
  const user = authUser();

  if (['bookings', 'tickets/purchase', 'my/tickets', 'auth/me'].includes(path) && !user) {
    return json({ errors: ['Please log in to continue.'] }, 401);
  }

  if (path === 'auth/me' && method === 'GET') return json({ user: publicUser(user) });

  if (path === 'bookings' && method === 'GET') {
    return json(db.bookings.filter(b => b.userId === user.id));
  }

  if (path === 'bookings' && method === 'POST') {
    const room = rooms.find(r => r.id === Number(body.roomId));
    if (!isValidDate(body.checkIn) || !isValidDate(body.checkOut)) return json({ errors: ['Check-in and check-out dates are invalid.'] }, 400);
    if (!room) return json({ errors: ['Selected room does not exist.'] }, 400);

    const nights = Math.round((new Date(body.checkOut) - new Date(body.checkIn)) / 86400000);
    if (nights <= 0) return json({ errors: ['Check-out must be after check-in.'] }, 400);
    if (nights > 30) return json({ errors: ['Stays are limited to 30 nights.'] }, 400);
    if (isPast(body.checkIn)) return json({ errors: ['Check-in cannot be in the past.'] }, 400);

    const guests = Number(body.guests);
    if (!Number.isInteger(guests) || guests < 1 || guests > room.capacity) {
      return json({ errors: [`This room accommodates up to ${room.capacity} guests.`] }, 400);
    }

    if (db.bookings.some(b => b.roomId === room.id && body.checkIn < b.checkOut && body.checkOut > b.checkIn)) {
      return json({ errors: ['Those dates are already booked for this room. Please choose different dates.'] }, 409);
    }

    const booking = {
      id: db.nextBookingId++, userId: user.id, guestName: user.name, email: user.email,
      roomId: room.id, roomName: room.name, checkIn: body.checkIn, checkOut: body.checkOut,
      guests, nights, totalPrice: nights * room.price, createdAt: new Date().toISOString()
    };
    db.bookings.push(booking);
    await saveDB(store, db);
    return json({ message: 'Booking confirmed!', booking, confirmation: `HP-${booking.id}` }, 201);
  }

  if (path.startsWith('bookings/') && method === 'DELETE') {
    const id = Number(path.split('/')[1]);
    const idx = db.bookings.findIndex(b => b.id === id && (b.userId === user.id || user.role === 'admin'));
    if (idx === -1) return json({ errors: ['Booking not found.'] }, 404);
    db.bookings.splice(idx, 1);
    await saveDB(store, db);
    return json({ message: 'Booking cancelled.' });
  }

  if (path === 'tickets/purchase' && method === 'POST') {
    const type = ticketTypes.find(t => t.id === body.typeId);
    if (!type) return json({ errors: ['Unknown ticket type.'] }, 400);
    if (!isValidDate(body.date)) return json({ errors: ['Please choose a valid visit date.'] }, 400);
    if (isPast(body.date)) return json({ errors: ['Visit date cannot be in the past.'] }, 400);

    const qty = Number(body.quantity);
    if (!Number.isInteger(qty) || qty < 1 || qty > 10) return json({ errors: ['Quantity must be between 1 and 10 tickets.'] }, 400);

    const purchase = {
      id: db.nextTicketId++, userId: user.id, typeId: type.id, typeName: type.name,
      unitPrice: type.price, date: body.date, quantity: qty, total: qty * type.price,
      code: `TKT-${db.nextTicketId}`, purchasedAt: new Date().toISOString()
    };
    db.ticketPurchases.push(purchase);
    await saveDB(store, db);
    return json({ message: `${qty} × ${type.name} confirmed!`, purchase }, 201);
  }

  if (path === 'my/tickets' && method === 'GET') {
    return json(db.ticketPurchases.filter(t => t.userId === user.id));
  }

  // ---------- Admin ----------
  if (path.startsWith('admin/')) {
    if (!user || user.role !== 'admin') return json({ errors: ['Admin access required.'] }, user ? 403 : 401);

    if (path === 'admin/stats') {
      const roomRevenue = db.bookings.reduce((s, b) => s + b.totalPrice, 0);
      const ticketRevenue = db.ticketPurchases.reduce((s, t) => s + t.total, 0);
      return json({
        totalUsers: db.users.length,
        totalBookings: db.bookings.length,
        roomRevenue,
        ticketsSold: db.ticketPurchases.reduce((s, t) => s + t.quantity, 0),
        ticketRevenue,
        totalRevenue: roomRevenue + ticketRevenue
      });
    }
    if (path === 'admin/users') {
      return json(db.users.map(publicUser).map(u => ({
        ...u,
        bookings: db.bookings.filter(b => b.userId === u.id).length,
        tickets: db.ticketPurchases.filter(t => t.userId === u.id).length
      })));
    }
    if (path === 'admin/bookings') return json(db.bookings);
    if (path === 'admin/tickets') {
      return json(db.ticketPurchases.map(t => ({
        ...t,
        userName: db.users.find(u => u.id === t.userId)?.name || 'Unknown'
      })));
    }
  }

  return json({ errors: ['Endpoint not found.'] }, 404);
};

export const config = { path: ['/api', '/api/*'] };
