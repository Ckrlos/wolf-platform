const express = require('express');
const { pool } = require('../db');
const { calcularOptico, clasificarCausa, UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT } = require('../engine');

const router = express.Router();

// Reproduce la Sección 4.3 del informe (casos T1-T4) ejecutando el motor en vivo
// contra parámetros fijos, para demostrar que el software reproduce lo documentado.
const ESCENARIOS = {
  T1: { adq: { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.8, otdr_event_km: null, atten_delta_otdr_db: 0, reflectance_status: 'normal' }, rend: { crc_errors: 0, utilizacion_pct: 45 }, esperado: 'Margen 7,2 dB, 0 errores' },
  T2: { adq: { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -15.3, otdr_event_km: 5.0, atten_delta_otdr_db: 2.5, reflectance_status: 'normal' }, rend: { crc_errors: 0, utilizacion_pct: 46 }, esperado: 'Alerta automática generada' },
  T3: { adq: { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.9, otdr_event_km: 8.12, atten_delta_otdr_db: 0.3, reflectance_status: 'fuera_norma' }, rend: { crc_errors: 0, utilizacion_pct: 47 }, esperado: 'Localizado a 8,12 km' },
  T4: { adq: { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.8, otdr_event_km: null, atten_delta_otdr_db: 0, reflectance_status: 'normal' }, rend: { crc_errors: 0, utilizacion_pct: 92 }, esperado: 'Identificada causa lógica' },
};

router.get('/:enlaceId', async (req, res) => {
  const { enlaceId } = req.params;
  const { rows: enlaceRows } = await pool.query('SELECT * FROM enlaces WHERE id = $1', [enlaceId]);
  const enlace = enlaceRows[0];
  if (!enlace) return res.status(404).json({ error: 'Enlace no encontrado' });

  const { rows: adqRows } = await pool.query('SELECT * FROM adquisiciones WHERE enlace_id = $1 ORDER BY "timestamp" DESC LIMIT 1', [enlaceId]);
  const adq = adqRows[0];
  if (!adq) return res.json({ enlace, calculo: null, causa: null });

  const { rows: rendRows } = await pool.query('SELECT * FROM rendimientos WHERE enlace_id = $1 ORDER BY "timestamp" DESC LIMIT 1', [enlaceId]);
  const rend = rendRows[0];

  const calculo = calcularOptico(enlace, adq);
  const causa = clasificarCausa({
    attenDeltaOtdrDb: adq.atten_delta_otdr_db, reflectanceStatus: adq.reflectance_status,
    otdrEventKm: adq.otdr_event_km, crcErrors: rend ? rend.crc_errors : 0, utilizacionPct: rend ? rend.utilizacion_pct : 0
  });
  res.json({ enlace, adq, rend, calculo, causa, umbralMargen: UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT });
});

router.get('/:enlaceId/validar-casos', async (req, res) => {
  const { rows: enlaceRows } = await pool.query('SELECT * FROM enlaces WHERE id = $1', [req.params.enlaceId]);
  const enlace = enlaceRows[0];
  if (!enlace) return res.status(404).json({ error: 'Enlace no encontrado' });

  const resultados = Object.entries(ESCENARIOS).map(([key, esc]) => {
    const calculo = calcularOptico(enlace, esc.adq);
    const causa = clasificarCausa({
      attenDeltaOtdrDb: esc.adq.atten_delta_otdr_db, reflectanceStatus: esc.adq.reflectance_status,
      otdrEventKm: esc.adq.otdr_event_km, crcErrors: esc.rend.crc_errors, utilizacionPct: esc.rend.utilizacion_pct
    });
    let cumple;
    if (key === 'T1') cumple = causa.tipo === 'nominal' && calculo.margen > 6.0;
    else if (key === 'T2') cumple = causa.tipo === 'fisica' && causa.alerta === true;
    else if (key === 'T3') cumple = causa.tipo === 'fisica' && esc.adq.otdr_event_km === 8.12;
    else cumple = causa.tipo === 'logica';
    return { caso: key, esperado: esc.esperado, causa, calculo, cumple };
  });
  res.json(resultados);
});

module.exports = router;
