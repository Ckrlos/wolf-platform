const PDFDocument = require('pdfkit');

function construirTextoReporte({ enlace, adq, rend, calculo, causa, consumidoPct, umbralMargen }) {
  const alertaMargen = consumidoPct >= umbralMargen;
  const fecha = new Date().toLocaleString('es-CL');
  return `PLATAFORMA WOLF — REPORTE TÉCNICO DE AUDITORÍA
Generado: ${fecha}

ENLACE: ${enlace.id} — ${enlace.nombre}
Extremo A: ${enlace.extremo_a || '—'}   Extremo B: ${enlace.extremo_b || '—'}
Tipo de fibra: ${enlace.tipo_fibra}   Longitud: ${enlace.longitud_km} km   Conector: ${enlace.conector_tipo || '—'}

MEDICIÓN BASE (${new Date(adq.timestamp).toLocaleString('es-CL')})
  Longitud de onda: ${adq.wavelength_nm} nm
  Potencia Tx: ${adq.tx_dbm} dBm   Potencia Rx: ${adq.rx_dbm} dBm
  Evento OTDR: ${adq.otdr_event_km != null ? adq.otdr_event_km + ' km (Δ ' + adq.atten_delta_otdr_db + ' dB)' : 'sin evento registrado'}
  Reflectancia: ${adq.reflectance_status === 'fuera_norma' ? 'FUERA DE NORMA' : 'normal'}

RESULTADOS DEL CÁLCULO ÓPTICO
  Atenuación nominal (ITU-T G.652.D): ${calculo.atenNom.toFixed(2)} dB
  Atenuación real medida: ${calculo.atenReal.toFixed(2)} dB
  Presupuesto óptico: ${calculo.presupuesto.toFixed(2)} dB
  Margen óptico medido: ${calculo.margen.toFixed(2)} dB  (base de diseño: ${enlace.margen_base_db} dB)
  Margen consumido: ${consumidoPct.toFixed(1)}%  ${alertaMargen ? '>> ALERTA PREVENTIVA (REQ-04, umbral ' + umbralMargen + '%)' : '(dentro de umbral)'}
  Cumplimiento normativo (REQ-03): ${calculo.cumple ? 'CUMPLE' : 'NO CUMPLE'}

RENDIMIENTO DE RED
${rend ? `  Throughput: ${rend.throughput_mbps} Mbps   Utilización: ${rend.utilizacion_pct}%   Latencia: ${rend.latencia_ms} ms   Errores CRC: ${rend.crc_errors}` : '  Sin registro de rendimiento asociado.'}

DIAGNÓSTICO (Link & Logic)
  Causa raíz: [${causa.tipo.toUpperCase()}] ${causa.causa}
  Detalle: ${causa.detalle}
  Alerta técnica: ${causa.alerta ? 'SÍ' : 'NO'}

RECOMENDACIÓN (Forward)
  ${causa.recomendacion}

---
Metodología WOLF (What/Why · Observe · Link&Logic · Forward) — Alineado a ITU-T G.652.D, IEC 61280, SUBTEL y ANSI/TIA-568-C.2.`;
}

function generarPdfReporte(texto, res) {
  const doc = new PDFDocument({ margin: 50 });
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', 'attachment; filename="reporte-wolf.pdf"');
  doc.pipe(res);
  doc.font('Helvetica-Bold').fontSize(16).text('Plataforma WOLF — Reporte Técnico', { align: 'left' });
  doc.moveDown();
  doc.font('Courier').fontSize(9.5);
  for (const line of texto.split('\n')) {
    doc.text(line);
  }
  doc.end();
}

module.exports = { construirTextoReporte, generarPdfReporte };
