const express = require('express');
const { pool } = require('../db');
const { requireRole } = require('../auth');
const { calcularOptico, clasificarCausa, UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT } = require('../engine');
const { evaluarYRegistrarAlertas } = require('../alerts');

const router = express.Router();

router.get('/', async (req, res) => {
  const { enlaceId } = req.query;
  const { rows } = await pool.query(
    enlaceId
      ? 'SELECT * FROM rendimientos WHERE enlace_id = $1 ORDER BY "timestamp" DESC'
      : 'SELECT * FROM rendimientos ORDER BY "timestamp" DESC',
    enlaceId ? [enlaceId] : []
  );
  res.json(rows);
});

router.post('/', requireRole('admin', 'tecnico'), async (req, res) => {
  const r = req.body;
  if (!r.enlace_id || r.throughput_mbps == null || r.utilizacion_pct == null || r.latencia_ms == null) {
    return res.status(400).json({ error: 'enlace_id, throughput_mbps, utilizacion_pct y latencia_ms son requeridos' });
  }
  const { rows: enlaceRows } = await pool.query('SELECT * FROM enlaces WHERE id = $1', [r.enlace_id]);
  const enlace = enlaceRows[0];
  if (!enlace) return res.status(404).json({ error: 'Enlace no encontrado' });

  const { rows } = await pool.query(
    `INSERT INTO rendimientos (enlace_id, throughput_mbps, utilizacion_pct, latencia_ms, crc_errors, created_by)
     VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
    [r.enlace_id, r.throughput_mbps, r.utilizacion_pct, r.latencia_ms, r.crc_errors ?? 0, req.user.sub]
  );
  const rend = rows[0];

  const { rows: ultimaAdq } = await pool.query(
    'SELECT * FROM adquisiciones WHERE enlace_id = $1 ORDER BY "timestamp" DESC LIMIT 1', [r.enlace_id]
  );
  const adq = ultimaAdq[0];
  if (adq) {
    const calculo = calcularOptico(enlace, adq);
    const causa = clasificarCausa({
      attenDeltaOtdrDb: adq.atten_delta_otdr_db, reflectanceStatus: adq.reflectance_status,
      otdrEventKm: adq.otdr_event_km, crcErrors: rend.crc_errors, utilizacionPct: rend.utilizacion_pct
    });
    await evaluarYRegistrarAlertas({ enlace, causa, consumidoPct: calculo.consumidoPct, umbralMargen: UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT });
  }

  res.status(201).json(rend);
});

router.delete('/:id', requireRole('admin', 'tecnico'), async (req, res) => {
  await pool.query('DELETE FROM rendimientos WHERE id = $1', [req.params.id]);
  res.status(204).end();
});

module.exports = router;
