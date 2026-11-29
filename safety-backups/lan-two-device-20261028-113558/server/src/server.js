import express from 'express';
import http from 'node:http';
import https from 'node:https';
import { readFileSync } from 'node:fs';
import cors from 'cors';
import dotenv from 'dotenv';
import { Server } from 'socket.io';
import { pool } from './config/db.js';
import authRoutes from './routes/auth.js';
import interviewRoutes from './routes/interviews.js';
import questionRoutes from './routes/questions.js';
import { attachSockets } from './sockets/index.js';

dotenv.config();
const app = express();
const certificateFile = process.env.HTTPS_CERT_FILE;
const keyFile = process.env.HTTPS_KEY_FILE;
if (Boolean(certificateFile) !== Boolean(keyFile)) throw new Error('HTTPS_CERT_FILE and HTTPS_KEY_FILE must both be set for backend HTTPS.');
const server = certificateFile ? https.createServer({ cert: readFileSync(certificateFile), key: readFileSync(keyFile) }, app) : http.createServer(app);
const allowedOrigins = (process.env.CLIENT_ORIGINS || process.env.CLIENT_ORIGIN || 'http://localhost:5173').split(',').map(value => value.trim()).filter(Boolean);
const origin = (requestOrigin, callback) => {
  if (!requestOrigin || allowedOrigins.includes(requestOrigin)) return callback(null, true);
  return callback(new Error('Origin is not allowed by InterviewShield CORS policy.'));
};
const corsOptions = {
  origin,
  methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization'],
};
app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', async (_req, res) => {
  try { await pool.query('SELECT 1'); res.json({ ok: true, database: 'connected' }); }
  catch { res.status(503).json({ ok: false, database: 'disconnected' }); }
});
app.use('/api/auth', authRoutes);
app.use('/api/questions', questionRoutes);
app.use('/api/interviews', interviewRoutes);
app.use((err, _req, res, _next) => { console.error(err); res.status(500).json({ error: 'Unexpected server error.' }); });

const io = new Server(server, { cors: { origin, methods: ['GET', 'POST'] } });
app.set('io', io);
attachSockets(io);
const port = Number(process.env.PORT || 4000);
const host = process.env.HOST || '0.0.0.0';
const protocol = certificateFile ? 'https' : 'http';
server.listen(port, host, () => console.log(`InterviewShield API and Socket.IO listening on ${protocol}://${host}:${port}; allowed frontend origins: ${allowedOrigins.join(', ')}`));
