require('dotenv').config();
const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const bcrypt = require('bcryptjs');
const crypto = require('crypto');
const db = require('./db');
const { signUser, authenticate, allowRoles } = require('./auth');

const app = express();
const PORT = Number(process.env.PORT || 3000);
app.use(helmet());
app.use(cors({ origin: process.env.CORS_ORIGIN || 'http://localhost:8080' }));
app.use(express.json({ limit: '1mb' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30 }));
app.use('/api', rateLimit({ windowMs: 15 * 60 * 1000, limit: 300 }));

const asyncRoute = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
const clean = (v) => typeof v === 'string' ? v.trim() : v;

async function ensureAdmin() {
  const email = (process.env.ADMIN_EMAIL || 'admin@campus.local').toLowerCase();
  const exists = await db.query('SELECT id FROM users WHERE email=$1', [email]);
  if (exists.rowCount) return;
  const password = process.env.ADMIN_PASSWORD || 'ChangeMe123!';
  const hash = await bcrypt.hash(password, 12);
  await db.query(
    'INSERT INTO users(full_name,email,password_hash,role) VALUES($1,$2,$3,$4)',
    [process.env.ADMIN_NAME || 'ServiceHub Administrator', email, hash, 'admin']
  );
  console.log(`Initial admin created: ${email}. Change the password after first login.`);
}

app.get('/api/health', asyncRoute(async (_req, res) => {
  await db.query('SELECT 1');
  res.json({ status: 'ok', service: 'servicehub-api', database: 'connected' });
}));

app.post('/api/auth/register', asyncRoute(async (req, res) => {
  const fullName = clean(req.body.fullName);
  const email = clean(req.body.email)?.toLowerCase();
  const password = req.body.password;
  if (!fullName || !email || !password || password.length < 10) {
    return res.status(400).json({ error: 'Name, valid email and password (at least 10 characters) are required.' });
  }
  const hash = await bcrypt.hash(password, 12);
  try {
    const result = await db.query(
      `INSERT INTO users(full_name,email,password_hash,role)
       VALUES($1,$2,$3,'student')
       RETURNING id,full_name,email,role,created_at`,
      [fullName, email, hash]
    );
    const user = result.rows[0];
    res.status(201).json({ user, token: signUser(user) });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'An account with this email already exists.' });
    throw err;
  }
}));

app.post('/api/auth/login', asyncRoute(async (req, res) => {
  const email = clean(req.body.email)?.toLowerCase();
  const password = req.body.password;
  if (!email || !password) return res.status(400).json({ error: 'Email and password are required.' });
  const result = await db.query('SELECT * FROM users WHERE email=$1', [email]);
  const user = result.rows[0];
  if (!user || !(await bcrypt.compare(password, user.password_hash))) {
    return res.status(401).json({ error: 'Email or password is incorrect.' });
  }
  res.json({
    user: { id: user.id, full_name: user.full_name, email: user.email, role: user.role },
    token: signUser(user)
  });
}));

app.get('/api/auth/me', authenticate, asyncRoute(async (req, res) => {
  const result = await db.query(
    'SELECT id,full_name,email,role,created_at FROM users WHERE id=$1',
    [req.user.sub]
  );
  if (!result.rowCount) return res.status(404).json({ error: 'User not found.' });
  res.json({ user: result.rows[0] });
}));

app.get('/api/categories', authenticate, asyncRoute(async (_req, res) => {
  const result = await db.query('SELECT id,name,description FROM categories ORDER BY name');
  res.json({ categories: result.rows });
}));

app.get('/api/users/agents', authenticate, allowRoles('agent', 'admin'), asyncRoute(async (_req, res) => {
  const result = await db.query("SELECT id,full_name,email FROM users WHERE role IN ('agent','admin') ORDER BY full_name");
  res.json({ agents: result.rows });
}));

app.post('/api/tickets', authenticate, asyncRoute(async (req, res) => {
  const subject = clean(req.body.subject);
  const description = clean(req.body.description);
  const priority = req.body.priority || 'medium';
  const categoryId = req.body.categoryId || null;
  const location = clean(req.body.location) || null;
  if (!subject || subject.length > 180 || !description || description.length > 10000) {
    return res.status(400).json({ error: 'Subject (max 180 chars) and description (max 10,000 chars) are required.' });
  }
  if (!['low','medium','high','urgent'].includes(priority)) return res.status(400).json({ error: 'Invalid priority.' });
  const ticketNumber = `SH-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;
  const result = await db.query(
    `INSERT INTO tickets(ticket_number,requester_id,category_id,subject,description,priority,location)
     VALUES($1,$2,$3,$4,$5,$6,$7)
     RETURNING *`,
    [ticketNumber, req.user.sub, categoryId, subject, description, priority, location]
  );
  res.status(201).json({ ticket: result.rows[0] });
}));

app.get('/api/tickets', authenticate, asyncRoute(async (req, res) => {
  const { status, search } = req.query;
  const values = [];
  let where = '';
  if (req.user.role === 'student') {
    values.push(req.user.sub);
    where = `WHERE t.requester_id=$${values.length}`;
  } else if (req.user.role === 'agent') {
    values.push(req.user.sub);
    where = `WHERE (t.assignee_id=$${values.length} OR t.assignee_id IS NULL)`;
  }
  if (status) {
    values.push(status);
    where += `${where ? ' AND' : ' WHERE'} t.status=$${values.length}`;
  }
  if (search) {
    values.push(`%${String(search).slice(0,100)}%`);
    where += `${where ? ' AND' : ' WHERE'} (t.ticket_number ILIKE $${values.length} OR t.subject ILIKE $${values.length})`;
  }
  const result = await db.query(
    `SELECT t.id,t.ticket_number,t.subject,t.description,t.priority,t.status,t.location,
            t.created_at,t.updated_at,t.requester_id,t.assignee_id,
            u.full_name AS requester_name,a.full_name AS assignee_name,c.name AS category
     FROM tickets t JOIN users u ON u.id=t.requester_id
     LEFT JOIN users a ON a.id=t.assignee_id LEFT JOIN categories c ON c.id=t.category_id
     ${where} ORDER BY t.updated_at DESC LIMIT 200`,
    values
  );
  res.json({ tickets: result.rows });
}));

app.get('/api/tickets/:id', authenticate, asyncRoute(async (req, res) => {
  const result = await db.query(
    `SELECT t.*,u.full_name AS requester_name,u.email AS requester_email,
            a.full_name AS assignee_name,c.name AS category
     FROM tickets t JOIN users u ON u.id=t.requester_id
     LEFT JOIN users a ON a.id=t.assignee_id LEFT JOIN categories c ON c.id=t.category_id
     WHERE t.id=$1`,
    [req.params.id]
  );
  const ticket = result.rows[0];
  if (!ticket) return res.status(404).json({ error: 'Ticket not found.' });
  if (req.user.role === 'student' && String(ticket.requester_id) !== String(req.user.sub)) {
    return res.status(403).json({ error: 'You cannot view this ticket.' });
  }
  const comments = await db.query(
    `SELECT c.id,c.body,c.created_at,u.full_name AS author_name,u.role AS author_role
     FROM ticket_comments c JOIN users u ON u.id=c.author_id
     WHERE c.ticket_id=$1 ORDER BY c.created_at`,
    [req.params.id]
  );
  res.json({ ticket, comments: comments.rows });
}));

app.patch('/api/tickets/:id', authenticate, allowRoles('agent','admin'), asyncRoute(async (req, res) => {
  const allowed = ['status','priority','assigneeId','categoryId'];
  const updates = [];
  const values = [];
  for (const key of allowed) {
    if (req.body[key] === undefined) continue;
    const map = { status: 'status', priority: 'priority', assigneeId: 'assignee_id', categoryId: 'category_id' };
    if (key === 'status' && !['open','in_progress','waiting','resolved','closed'].includes(req.body[key])) {
      return res.status(400).json({ error: 'Invalid status.' });
    }
    if (key === 'priority' && !['low','medium','high','urgent'].includes(req.body[key])) {
      return res.status(400).json({ error: 'Invalid priority.' });
    }
    values.push(req.body[key] === '' ? null : req.body[key]);
    updates.push(`${map[key]}=$${values.length}`);
  }
  if (!updates.length) return res.status(400).json({ error: 'No supported fields supplied.' });
  updates.push('updated_at=NOW()');
  values.push(req.params.id);
  const result = await db.query(
    `UPDATE tickets SET ${updates.join(',')} WHERE id=$${values.length} RETURNING *`, values
  );
  if (!result.rowCount) return res.status(404).json({ error: 'Ticket not found.' });
  res.json({ ticket: result.rows[0] });
}));

app.post('/api/tickets/:id/comments', authenticate, asyncRoute(async (req, res) => {
  const body = clean(req.body.body);
  if (!body || body.length > 5000) return res.status(400).json({ error: 'Comment is required (max 5,000 chars).' });
  const ticket = await db.query('SELECT requester_id FROM tickets WHERE id=$1', [req.params.id]);
  if (!ticket.rowCount) return res.status(404).json({ error: 'Ticket not found.' });
  if (req.user.role === 'student' && String(ticket.rows[0].requester_id) !== String(req.user.sub)) {
    return res.status(403).json({ error: 'You cannot comment on this ticket.' });
  }
  const result = await db.query(
    'INSERT INTO ticket_comments(ticket_id,author_id,body) VALUES($1,$2,$3) RETURNING id,body,created_at',
    [req.params.id, req.user.sub, body]
  );
  await db.query('UPDATE tickets SET updated_at=NOW() WHERE id=$1', [req.params.id]);
  res.status(201).json({ comment: result.rows[0] });
}));

app.get('/api/dashboard', authenticate, allowRoles('agent','admin'), asyncRoute(async (_req, res) => {
  const result = await db.query(
    `SELECT COUNT(*)::int AS total,
      COUNT(*) FILTER (WHERE status='open')::int AS open,
      COUNT(*) FILTER (WHERE status='in_progress')::int AS in_progress,
      COUNT(*) FILTER (WHERE status='waiting')::int AS waiting,
      COUNT(*) FILTER (WHERE status='resolved')::int AS resolved,
      COUNT(*) FILTER (WHERE priority='urgent' AND status NOT IN ('resolved','closed'))::int AS urgent
     FROM tickets`
  );
  res.json({ metrics: result.rows[0] });
}));

app.use((req, res) => res.status(404).json({ error: 'Route not found.' }));
app.use((err, _req, res, _next) => {
  console.error(err);
  if (err.code === '23503') return res.status(400).json({ error: 'Referenced category, user or ticket does not exist.' });
  res.status(500).json({ error: 'Internal server error.' });
});

ensureAdmin()
  .then(() => app.listen(PORT, '0.0.0.0', () => console.log(`ServiceHub API listening on ${PORT}`)))
  .catch((err) => { console.error('Startup failed:', err); process.exit(1); });
