const express = require('express');
const { pool } = require('../db');
const { requireRole } = require('../auth');
const { calcularOptico, clasificarCausa, UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT } = require('../engine');
const { construirTextoReporte, generarPdfReporte } = require('../pdf');

const router = express.Router();

async function contextoReporte(enlaceId, adqId, rendId) {
  const { rows: enlaceRows } = await pool.query('SELECT * FROM enlaces WHERE id = $1', [enlaceId]);
  const enlace = enlaceRows[0];
  if (!enlace) return null;
  const { rows: adqRows } = adqId
    ? await pool.query('SELECT * FROM adquisiciones WHERE id = $1', [adqId])
    : await pool.query('SELECT * FROM adquisiciones WHERE enlace_id = $1 ORDER BY "timestamp" DESC LIMIT 1', [enlaceId]);
  const adq = adqRows[0];
  if (!adq) return { enlace, adq: null };
  const { rows: rendRows } = rendId
    ? await pool.query('SELECT * FROM rendimientos WHERE id = $1', [rendId])
    : await pool.query('SELECT * FROM rendimientos WHERE enlace_id = $1 ORDER BY "timestamp" DESC LIMIT 1', [enlaceId]);
  const rend = rendRows[0];

  const calculo = calcularOptico(enlace, adq);
  const causa = clasificarCausa({
    attenDeltaOtdrDb: adq.atten_delta_otdr_db, reflectanceStatus: adq.reflectance_status,
    otdrEventKm: adq.otdr_event_km, crcErrors: rend ? rend.crc_errors : 0, utilizacionPct: rend ? rend.utilizacion_pct : 0
  });
  return { enlace, adq, rend, calculo, causa };
}

router.get('/', async (req, res) => {
  const { rows } = await pool.query('SELECT id, enlace_id, "timestamp", causa FROM reportes ORDER BY "timestamp" DESC');
  res.json(rows);
});

router.get('/:id', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM reportes WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Reporte no encontrado' });
  res.json(rows[0]);
});

router.post('/', requireRole('admin', 'tecnico'), async (req, res) => {
  const { enlaceId, adqId, rendId } = req.body || {};
  if (!enlaceId) return res.status(400).json({ error: 'enlaceId es requerido' });
  const ctx = await contextoReporte(enlaceId, adqId, rendId);
  if (!ctx || !ctx.adq) return res.status(404).json({ error: 'No hay mediciones para este enlace' });

  const texto = construirTextoReporte({ ...ctx, consumidoPct: ctx.calculo.consumidoPct, umbralMargen: UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT });
  const { rows } = await pool.query(
    'INSERT INTO reportes (enlace_id, causa, texto, created_by) VALUES ($1,$2,$3,$4) RETURNING *',
    [enlaceId, ctx.causa.causa, texto, req.user.sub]
  );
  res.status(201).json(rows[0]);
});

router.get('/:id/pdf', async (req, res) => {
  const { rows } = await pool.query('SELECT * FROM reportes WHERE id = $1', [req.params.id]);
  if (!rows[0]) return res.status(404).json({ error: 'Reporte no encontrado' });
  generarPdfReporte(rows[0].texto, res);
});

module.exports = router;
