const express = require('express');
const { pool } = require('../db');
const { requireRole } = require('../auth');

const router = express.Router();

router.get('/', async (req, res) => {
  const { enlaceId } = req.query;
  const { rows } = await pool.query(
    enlaceId
      ? 'SELECT * FROM alertas WHERE enlace_id = $1 ORDER BY "timestamp" DESC'
      : 'SELECT * FROM alertas ORDER BY "timestamp" DESC LIMIT 100',
    enlaceId ? [enlaceId] : []
  );
  res.json(rows);
});

router.patch('/:id/atender', requireRole('admin', 'tecnico'), async (req, res) => {
  const { rows } = await pool.query('UPDATE alertas SET atendida = true WHERE id = $1 RETURNING *', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Alerta no encontrada' });
  res.json(rows[0]);
});

module.exports = router;
