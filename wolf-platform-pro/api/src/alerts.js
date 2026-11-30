const { pool } = require('./db');

const ALERT_WEBHOOK_URL = process.env.ALERT_WEBHOOK_URL || null;

// Evalúa el diagnóstico (causa.alerta) y el margen consumido (REQ-04) y, si corresponde,
// registra la alerta en la tabla `alertas` y la notifica a un webhook externo (Slack-compatible)
// si ALERT_WEBHOOK_URL está configurado. Si no hay webhook, igual queda registrada en la BD
// y visible en GET /api/alertas — el canal de notificación es intercambiable sin tocar el motor.
async function evaluarYRegistrarAlertas({ enlace, causa, consumidoPct, umbralMargen }) {
  const alertasCreadas = [];

  if (causa.alerta) {
    alertasCreadas.push({
      enlace_id: enlace.id,
      tipo: causa.tipo === 'fisica' ? 'causa_fisica' : 'causa_logica',
      mensaje: `${causa.causa} — ${causa.detalle}`,
      nivel: causa.tipo === 'fisica' ? 'critical' : 'warning',
    });
  }

  if (consumidoPct >= umbralMargen) {
    alertasCreadas.push({
      enlace_id: enlace.id,
      tipo: 'margen_preventivo',
      mensaje: `Margen óptico consumido en ${consumidoPct.toFixed(1)}% (umbral REQ-04: ${umbralMargen}%). Programar mantenimiento preventivo.`,
      nivel: 'warning',
    });
  }

  for (const a of alertasCreadas) {
    await pool.query(
      'INSERT INTO alertas (enlace_id, tipo, mensaje, nivel) VALUES ($1, $2, $3, $4)',
      [a.enlace_id, a.tipo, a.mensaje, a.nivel]
    );
    console.log(`[alerta:${a.nivel}] ${a.enlace_id} — ${a.mensaje}`);
    await notificarWebhook(a);
  }
  return alertasCreadas;
}

async function notificarWebhook(alerta) {
  if (!ALERT_WEBHOOK_URL || typeof fetch !== 'function') return;
  try {
    await fetch(ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: `[Plataforma WOLF · ${alerta.nivel.toUpperCase()}] ${alerta.enlace_id}: ${alerta.mensaje}` }),
    });
  } catch (e) {
    console.warn('[alerta] no se pudo notificar al webhook:', e.message);
  }
}

module.exports = { evaluarYRegistrarAlertas };
