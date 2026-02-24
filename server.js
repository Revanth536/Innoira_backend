require('dotenv').config();
const express = require('express');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { getDb, dbRun, dbGet, dbAll } = require('./db');
const { generateReply } = require('./llm');

const app = express();
const PORT = process.env.PORT || 5000;

// ─── Middleware ───────────────────────────────────────────────────────────────
app.use(cors());
app.use(express.json());

// Rate limiting: 30 requests per minute per IP
const limiter = rateLimit({
  windowMs: 60 * 1000,
  max: 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Too many requests. Please slow down.' },
});
app.use('/api/', limiter);

// ─── Helper ───────────────────────────────────────────────────────────────────
async function ensureSession(sessionId) {
  const existing = await dbGet('SELECT id FROM sessions WHERE id = ?', [sessionId]);
  if (!existing) {
    await dbRun('INSERT INTO sessions (id) VALUES (?)', [sessionId]);
  } else {
    await dbRun('UPDATE sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [sessionId]);
  }
}

async function getRecentHistory(sessionId, pairs = 5) {
  const rows = await dbAll(
    `SELECT role, content FROM messages
     WHERE session_id = ?
     ORDER BY created_at DESC
     LIMIT ?`,
    [sessionId, pairs * 2]
  );
  return rows.reverse().map((r) => ({ role: r.role, content: r.content }));
}

// ─── Routes ──────────────────────────────────────────────────────────────────

// POST /api/chat
app.post('/api/chat', async (req, res) => {
  const { sessionId, message } = req.body;

  if (!sessionId || typeof sessionId !== 'string') {
    return res.status(400).json({ error: 'sessionId is required.' });
  }
  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'message is required.' });
  }

  try {
    getDb(); // ensure DB is initialized
  } catch (err) {
    console.error('DB error:', err);
    return res.status(500).json({ error: 'Database unavailable.' });
  }

  try {
    await ensureSession(sessionId);
    const history = await getRecentHistory(sessionId, 5);

    let reply, tokensUsed;
    try {
      ({ reply, tokensUsed } = await generateReply(history, message.trim()));
    } catch (llmErr) {
      console.error('LLM error:', llmErr.message,llmErr.status,llmErr.error);
      return res.status(502).json({ error: 'AI service unavailable. Please try again.' });
    }

    await dbRun('INSERT INTO messages (session_id, role, content) VALUES (?, ?, ?)', [sessionId, 'user', message.trim()]);
    await dbRun('INSERT INTO messages (session_id, role, content) VALUES (?, ?, ?)', [sessionId, 'assistant', reply]);
    await dbRun('UPDATE sessions SET updated_at = CURRENT_TIMESTAMP WHERE id = ?', [sessionId]);

    return res.json({ reply, tokensUsed });
  } catch (err) {
    console.error('Unexpected error:', err);
    return res.status(500).json({ error: 'Internal server error.' });
  }
});

// GET /api/conversations/:sessionId
app.get('/api/conversations/:sessionId', async (req, res) => {
  const { sessionId } = req.params;
  try {
    const session = await dbGet('SELECT * FROM sessions WHERE id = ?', [sessionId]);
    if (!session) return res.status(404).json({ error: 'Session not found.' });

    const messages = await dbAll(
      'SELECT * FROM messages WHERE session_id = ? ORDER BY created_at ASC',
      [sessionId]
    );
    return res.json({ sessionId, messages });
  } catch {
    return res.status(500).json({ error: 'Database unavailable.' });
  }
});

// GET /api/sessions
app.get('/api/sessions', async (req, res) => {
  try {
    const sessions = await dbAll(
      'SELECT id, created_at, updated_at FROM sessions ORDER BY updated_at DESC'
    );
    return res.json({ sessions });
  } catch {
    return res.status(500).json({ error: 'Database unavailable.' });
  }
});

// Health check
app.get('/health', (req, res) => res.json({ status: 'ok' }));

// ─── Start ────────────────────────────────────────────────────────────────────
app.listen(PORT, () => {
  console.log(`✅ Backend running at http://localhost:${PORT}`);
});