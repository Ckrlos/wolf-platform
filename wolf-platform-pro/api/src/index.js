const express = require('express');
const { pool } = require('./db');
const { seedUsuarios } = require('./seed');
const { authMiddleware } = require('./auth');

const app = express();
app.use(express.json());

app.use('/api/auth', require('./routes/auth'));

app.use('/api/enlaces', authMiddleware, require('./routes/enlaces'));
app.use('/api/adquisiciones', authMiddleware, require('./routes/adquisiciones'));
app.use('/api/rendimientos', authMiddleware, require('./routes/rendimientos'));
app.use('/api/analisis', authMiddleware, require('./routes/analisis'));
app.use('/api/reportes', authMiddleware, require('./routes/reportes'));
app.use('/api/alertas', authMiddleware, require('./routes/alertas'));

app.get('/api/health', async (req, res) => {
  try {
    await pool.query('SELECT 1');
    res.json({ ok: true });
  } catch (e) {
    res.status(503).json({ ok: false, error: e.message });
  }
});

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: 'Error interno del servidor' });
});

const PORT = process.env.PORT || 3000;

async function start() {
  for (let i = 0; i < 20; i++) {
    try { await pool.query('SELECT 1'); break; }
    catch (e) { console.log('[startup] esperando a la base de datos...'); await new Promise(r => setTimeout(r, 1500)); }
  }
  await seedUsuarios();
  app.listen(PORT, () => console.log(`[wolf-api] escuchando en puerto ${PORT}`));
}

start();

module.exports = app;
