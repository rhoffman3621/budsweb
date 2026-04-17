const express = require('express');
const path = require('path');
const fs = require('fs');
const multer = require('multer');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const Database = require('better-sqlite3');
const cors = require('cors');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3000;
const JWT_SECRET = process.env.JWT_SECRET || 'change-this-secret';

// Ensure directories exist
const uploadsDir = path.join(__dirname, 'uploads');
const dbDir = path.join(__dirname, 'db');
[uploadsDir, dbDir].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

// Database setup
const db = new Database(path.join(dbDir, 'gallery.db'));

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE NOT NULL,
    email TEXT UNIQUE NOT NULL,
    password TEXT NOT NULL,
    is_admin INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  );

  CREATE TABLE IF NOT EXISTS images (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    filename TEXT NOT NULL,
    original_name TEXT NOT NULL,
    title TEXT DEFAULT '',
    description TEXT DEFAULT '',
    tags TEXT DEFAULT '',
    file_size INTEGER DEFAULT 0,
    downloads INTEGER DEFAULT 0,
    uploaded_by INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    FOREIGN KEY (uploaded_by) REFERENCES users(id)
  );
`);

// Seed default admin account
const adminEmail = process.env.ADMIN_EMAIL || 'admin@budsweb.com';
const adminPass = process.env.ADMIN_PASSWORD || 'admin123';
if (!db.prepare('SELECT id FROM users WHERE is_admin = 1').get()) {
  const hashed = bcrypt.hashSync(adminPass, 10);
  db.prepare('INSERT OR IGNORE INTO users (username, email, password, is_admin) VALUES (?, ?, ?, 1)')
    .run('admin', adminEmail, hashed);
  console.log(`Admin created: ${adminEmail} / ${adminPass}`);
}

// Middleware
app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(uploadsDir));

// File upload config
const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadsDir),
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname).toLowerCase();
    cb(null, `${Date.now()}-${Math.random().toString(36).slice(2, 9)}${ext}`);
  }
});
const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/\.(jpe?g|png|gif|webp|avif)$/i.test(file.originalname)) cb(null, true);
    else cb(new Error('Only image files are allowed'));
  }
});

// Auth helpers
function authMiddleware(req, res, next) {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Authentication required' });
  try {
    req.user = jwt.verify(token, JWT_SECRET);
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired token' });
  }
}

function adminMiddleware(req, res, next) {
  if (!req.user?.is_admin) return res.status(403).json({ error: 'Admin access required' });
  next();
}

// ─── AUTH ROUTES ─────────────────────────────────────────────────────────────

app.post('/api/auth/register', (req, res) => {
  const { username, email, password } = req.body;
  if (!username?.trim() || !email?.trim() || !password) {
    return res.status(400).json({ error: 'All fields are required' });
  }
  if (password.length < 6) return res.status(400).json({ error: 'Password must be at least 6 characters' });
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return res.status(400).json({ error: 'Invalid email address' });

  try {
    const hashed = bcrypt.hashSync(password, 10);
    const result = db.prepare('INSERT INTO users (username, email, password) VALUES (?, ?, ?)')
      .run(username.trim(), email.trim().toLowerCase(), hashed);
    const user = { id: result.lastInsertRowid, username: username.trim(), email: email.trim().toLowerCase(), is_admin: 0 };
    const token = jwt.sign(user, JWT_SECRET, { expiresIn: '7d' });
    res.json({ token, user });
  } catch (err) {
    if (err.message.includes('UNIQUE')) res.status(409).json({ error: 'Username or email already taken' });
    else res.status(500).json({ error: 'Registration failed' });
  }
});

app.post('/api/auth/login', (req, res) => {
  const { email, password } = req.body;
  if (!email || !password) return res.status(400).json({ error: 'Email and password required' });

  const user = db.prepare('SELECT * FROM users WHERE email = ? OR username = ?').get(email, email);
  if (!user || !bcrypt.compareSync(password, user.password)) {
    return res.status(401).json({ error: 'Invalid credentials' });
  }
  const payload = { id: user.id, username: user.username, email: user.email, is_admin: user.is_admin };
  const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '7d' });
  res.json({ token, user: payload });
});

app.get('/api/auth/me', authMiddleware, (req, res) => {
  const user = db.prepare('SELECT id, username, email, is_admin, created_at FROM users WHERE id = ?').get(req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  res.json(user);
});

// ─── IMAGE ROUTES ─────────────────────────────────────────────────────────────

app.get('/api/images', authMiddleware, (req, res) => {
  const page = Math.max(1, parseInt(req.query.page) || 1);
  const limit = Math.min(24, parseInt(req.query.limit) || 12);
  const offset = (page - 1) * limit;

  const images = db.prepare(`
    SELECT i.id, i.filename, i.original_name, i.title, i.description, i.tags,
           i.file_size, i.downloads, i.created_at, u.username AS uploader
    FROM images i
    LEFT JOIN users u ON i.uploaded_by = u.id
    ORDER BY i.created_at DESC
    LIMIT ? OFFSET ?
  `).all(limit, offset);

  const { count } = db.prepare('SELECT COUNT(*) AS count FROM images').get();
  res.json({ images, total: count, page, pages: Math.ceil(count / limit), hasMore: offset + images.length < count });
});

app.get('/api/images/:id', authMiddleware, (req, res) => {
  const image = db.prepare(`
    SELECT i.*, u.username AS uploader FROM images i
    LEFT JOIN users u ON i.uploaded_by = u.id WHERE i.id = ?
  `).get(req.params.id);
  if (!image) return res.status(404).json({ error: 'Image not found' });
  res.json(image);
});

app.get('/api/images/:id/download', authMiddleware, (req, res) => {
  const image = db.prepare('SELECT * FROM images WHERE id = ?').get(req.params.id);
  if (!image) return res.status(404).json({ error: 'Image not found' });

  const filePath = path.join(uploadsDir, image.filename);
  if (!fs.existsSync(filePath)) return res.status(404).json({ error: 'File not found on disk' });

  db.prepare('UPDATE images SET downloads = downloads + 1 WHERE id = ?').run(req.params.id);
  res.download(filePath, image.original_name);
});

// ─── ADMIN ROUTES ─────────────────────────────────────────────────────────────

app.get('/api/admin/stats', authMiddleware, adminMiddleware, (req, res) => {
  const totalUsers = db.prepare('SELECT COUNT(*) AS c FROM users WHERE is_admin = 0').get().c;
  const totalImages = db.prepare('SELECT COUNT(*) AS c FROM images').get().c;
  const totalDownloads = db.prepare('SELECT COALESCE(SUM(downloads), 0) AS t FROM images').get().t;
  const recentImages = db.prepare(`
    SELECT i.id, i.filename, i.title, i.created_at, i.downloads, u.username AS uploader
    FROM images i LEFT JOIN users u ON i.uploaded_by = u.id
    ORDER BY i.created_at DESC LIMIT 8
  `).all();
  const recentUsers = db.prepare(
    'SELECT id, username, email, created_at FROM users WHERE is_admin = 0 ORDER BY created_at DESC LIMIT 8'
  ).all();
  res.json({ totalUsers, totalImages, totalDownloads, recentImages, recentUsers });
});

app.get('/api/admin/users', authMiddleware, adminMiddleware, (req, res) => {
  const users = db.prepare(
    'SELECT id, username, email, is_admin, created_at FROM users ORDER BY created_at DESC'
  ).all();
  res.json(users);
});

app.patch('/api/admin/users/:id', authMiddleware, adminMiddleware, (req, res) => {
  const userId = parseInt(req.params.id);
  if (userId === req.user.id) return res.status(400).json({ error: 'Cannot modify your own admin status' });
  const { is_admin } = req.body;
  db.prepare('UPDATE users SET is_admin = ? WHERE id = ?').run(is_admin ? 1 : 0, userId);
  res.json({ success: true });
});

app.delete('/api/admin/users/:id', authMiddleware, adminMiddleware, (req, res) => {
  const userId = parseInt(req.params.id);
  if (userId === req.user.id) return res.status(400).json({ error: 'Cannot delete yourself' });
  db.prepare('DELETE FROM users WHERE id = ?').run(userId);
  res.json({ success: true });
});

app.post('/api/admin/images', authMiddleware, adminMiddleware, upload.single('image'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'No image provided' });
  const { title = '', description = '', tags = '' } = req.body;
  const result = db.prepare(`
    INSERT INTO images (filename, original_name, title, description, tags, file_size, uploaded_by)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(req.file.filename, req.file.originalname, title.trim(), description.trim(), tags.trim(), req.file.size, req.user.id);
  res.json({ success: true, id: result.lastInsertRowid, filename: req.file.filename });
});

app.patch('/api/admin/images/:id', authMiddleware, adminMiddleware, (req, res) => {
  const { title, description, tags } = req.body;
  db.prepare('UPDATE images SET title = ?, description = ?, tags = ? WHERE id = ?')
    .run(title ?? '', description ?? '', tags ?? '', req.params.id);
  res.json({ success: true });
});

app.delete('/api/admin/images/:id', authMiddleware, adminMiddleware, (req, res) => {
  const image = db.prepare('SELECT * FROM images WHERE id = ?').get(req.params.id);
  if (!image) return res.status(404).json({ error: 'Image not found' });
  const filePath = path.join(uploadsDir, image.filename);
  if (fs.existsSync(filePath)) fs.unlinkSync(filePath);
  db.prepare('DELETE FROM images WHERE id = ?').run(req.params.id);
  res.json({ success: true });
});

// Catch-all: serve index for non-API routes not matched by static files
app.get('*', (req, res) => {
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'Not found' });
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`\n🖼  BudsWeb Gallery running at http://localhost:${PORT}`);
  console.log(`   Admin: ${adminEmail}`);
});
