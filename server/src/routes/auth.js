import { Router } from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { pool } from '../config/db.js';
import { authRequired } from '../middleware/auth.js';

const router = Router();
const validRoles = new Set(['recruiter', 'candidate']);

router.post('/register', async (req, res) => {
  try {
    const { name, email, password, role } = req.body || {};
    if (!name?.trim() || !email?.trim() || !password || password.length < 8 || !validRoles.has(role)) {
      return res.status(400).json({ error: 'Enter name, valid email, password (at least 8 characters), and role.' });
    }
    const passwordHash = await bcrypt.hash(password, 12);
    const [result] = await pool.execute(
      'INSERT INTO users (name, email, password_hash, role) VALUES (?, ?, ?, ?)',
      [name.trim(), email.trim().toLowerCase(), passwordHash, role]
    );
    const user = { id: result.insertId, name: name.trim(), email: email.trim().toLowerCase(), role };
    const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '8h' });
    res.status(201).json({ token, user });
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') return res.status(409).json({ error: 'An account with that email already exists.' });
    console.error(error);
    res.status(500).json({ error: 'Could not create account. Check the server and database.' });
  }
});

router.post('/login', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const password = String(req.body?.password || '');
    const [rows] = await pool.execute('SELECT id, name, email, password_hash, role FROM users WHERE email = ?', [email]);
    const found = rows[0];
    if (!found || !(await bcrypt.compare(password, found.password_hash))) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    const user = { id: found.id, name: found.name, email: found.email, role: found.role };
    const token = jwt.sign(user, process.env.JWT_SECRET, { expiresIn: '8h' });
    res.json({ token, user });
  } catch (error) {
    console.error(error);
    res.status(500).json({ error: 'Could not sign in. Check the server and database.' });
  }
});

router.get('/me', authRequired, (req, res) => res.json({ user: req.user }));
export default router;
