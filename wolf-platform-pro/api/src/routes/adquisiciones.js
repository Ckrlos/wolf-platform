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
      ? 'SELECT * FROM adquisiciones WHERE enlace_id = $1 ORDER BY "timestamp" DESC'
      : 'SELECT * FROM adquisiciones ORDER BY "timestamp" DESC',
    enlaceId ? [enlaceId] : []
  );
  res.json(rows);
});

router.post('/', requireRole('admin', 'tecnico'), async (req, res) => {
  const a = req.body;
  if (!a.enlace_id || a.tx_dbm == null || a.rx_dbm == null) {
    return res.status(400).json({ error: 'enlace_id, tx_dbm y rx_dbm son requeridos' });
  }
  const { rows: enlaceRows } = await pool.query('SELECT * FROM enlaces WHERE id = $1', [a.enlace_id]);
  const enlace = enlaceRows[0];
  if (!enlace) return res.status(404).json({ error: 'Enlace no encontrado' });

  const { rows } = await pool.query(
    `INSERT INTO adquisiciones (enlace_id, wavelength_nm, tx_dbm, rx_dbm, otdr_event_km, atten_delta_otdr_db, reflectance_status, nota, created_by)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
    [a.enlace_id, a.wavelength_nm || enlace.wavelength_default_nm, a.tx_dbm, a.rx_dbm,
     a.otdr_event_km ?? null, a.atten_delta_otdr_db ?? 0, a.reflectance_status || 'normal', a.nota || null, req.user.sub]
  );
  const adq = rows[0];

  // Si el enlace todavía no tiene línea base de atenuación, esta primera medición la define
  // (equivalente a la caracterización inicial de terreno — Sección 2.1 del informe).
  if (enlace.atenuacion_baseline_db == null) {
    enlace.atenuacion_baseline_db = adq.tx_dbm - adq.rx_dbm;
    await pool.query('UPDATE enlaces SET atenuacion_baseline_db = $1 WHERE id = $2', [enlace.atenuacion_baseline_db, enlace.id]);
  }

  // Dispara la correlación (Módulo 5) y las alertas automáticas en el mismo flujo de ingesta.
  const calculo = calcularOptico(enlace, adq);
  const { rows: ultimoRend } = await pool.query(
    'SELECT * FROM rendimientos WHERE enlace_id = $1 ORDER BY "timestamp" DESC LIMIT 1', [a.enlace_id]
  );
  const rend = ultimoRend[0];
  const causa = clasificarCausa({
    attenDeltaOtdrDb: adq.atten_delta_otdr_db, reflectanceStatus: adq.reflectance_status,
    otdrEventKm: adq.otdr_event_km, crcErrors: rend ? rend.crc_errors : 0, utilizacionPct: rend ? rend.utilizacion_pct : 0
  });
  const alertas = await evaluarYRegistrarAlertas({
    enlace, causa, consumidoPct: calculo.consumidoPct, umbralMargen: UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT
  });

  res.status(201).json({ adquisicion: adq, calculo, causa, alertas });
});

router.delete('/:id', requireRole('admin', 'tecnico'), async (req, res) => {
  await pool.query('DELETE FROM adquisiciones WHERE id = $1', [req.params.id]);
  res.status(204).end();
});

module.exports = router;
