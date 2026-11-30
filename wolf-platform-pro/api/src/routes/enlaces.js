const express = require('express');
const { pool } = require('../db');
const { requireRole } = require('../auth');

const router = express.Router();

router.get('/', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM enlaces ORDER BY id');
  res.json(rows);
});

router.post('/', requireRole('admin', 'tecnico'), async (req, res) => {
  const e = req.body;
  if (!e.id || !e.nombre || !e.longitud_km || !e.rx_sensibilidad_dbm || !e.margen_base_db) {
    return res.status(400).json({ error: 'id, nombre, longitud_km, rx_sensibilidad_dbm y margen_base_db son requeridos' });
  }
  const { rows } = await pool.query(
    `INSERT INTO enlaces (id, nombre, tipo_fibra, longitud_km, wavelength_default_nm, rx_sensibilidad_dbm, margen_base_db, atenuacion_baseline_db, conector_tipo, extremo_a, extremo_b, fecha_instalacion)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     ON CONFLICT (id) DO UPDATE SET nombre=$2, tipo_fibra=$3, longitud_km=$4, wavelength_default_nm=$5, rx_sensibilidad_dbm=$6, margen_base_db=$7, atenuacion_baseline_db=$8, conector_tipo=$9, extremo_a=$10, extremo_b=$11, fecha_instalacion=$12
     RETURNING *`,
    [e.id, e.nombre, e.tipo_fibra || 'Monomodo G.652.D', e.longitud_km, e.wavelength_default_nm || 1550,
     e.rx_sensibilidad_dbm, e.margen_base_db, e.atenuacion_baseline_db ?? null, e.conector_tipo || null, e.extremo_a || null, e.extremo_b || null, e.fecha_instalacion || null]
  );
  res.status(201).json(rows[0]);
});

router.delete('/:id', requireRole('admin'), async (req, res) => {
  await pool.query('DELETE FROM enlaces WHERE id = $1', [req.params.id]);
  res.status(204).end();
});

module.exports = router;
