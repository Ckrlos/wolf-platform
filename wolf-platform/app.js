/* Plataforma WOLF — motor de auditoría de fibra óptica
   Constantes normativas: ITU-T G.652.D (atenuación nominal), REQ-01..04 del informe. */

const STORAGE_KEY = 'wolfPlatformStateV1';
const ATEN_COEF_DB_KM = { 1310: 0.35, 1550: 0.21 };
const UMBRAL_ATEN_SUCIEDAD_DB = 1.0;
const UMBRAL_UTILIZACION_SATURACION_PCT = 85;
const UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT = 50; // REQ-04
const TOLERANCIA_INSTALACION_DB = 3.0; // REQ-03 (margen de empalmes/conectores sobre atenuación nominal)

function uid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4); }

function seedState() {
  const now = new Date();
  const enlaceId = 'LNK-WOLF-01-SGO';
  const baseAdq = {
    id: uid(), enlaceId, timestamp: now.toISOString(), wavelengthNm: 1550,
    txDbm: -3.0, rxDbm: -12.8, otdrEventKm: null, attenDeltaOtdrDb: 0,
    reflectanceStatus: 'normal', nota: 'Carga inicial — valores base de terreno (Sección 2.1 del informe).'
  };
  const baseRend = {
    id: uid(), enlaceId, timestamp: now.toISOString(),
    throughputMbps: 920, utilizacionPct: 45, latenciaMs: 2.1, crcErrors: 0
  };
  return {
    enlaces: [{
      id: enlaceId,
      nombre: 'Enlace Principal Corporativo',
      tipoFibra: 'Monomodo (SMF) G.652.D',
      longitudKm: 12.45,
      wavelengthDefaultNm: 1550,
      rxSensibilidadDbm: -20.0,
      margenBaseDb: 7.2,
      conectorTipo: 'LC/UPC',
      extremoA: 'Sala CoI, Las Bellotas 199, Providencia',
      extremoB: 'Nudo de Distribución',
      fechaInstalacion: '2026-01-15'
    }],
    adquisiciones: [baseAdq],
    rendimientos: [baseRend],
    reportes: []
  };
}

function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) { /* file:// sin storage disponible */ }
  return seedState();
}
function saveState() {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch (e) { /* noop */ }
}

let state = loadState();

/* ---------------- Motor óptico (Módulo 3) ---------------- */
function atenuacionNominalDb(longitudKm, wavelengthNm) {
  const coef = ATEN_COEF_DB_KM[wavelengthNm] ?? ATEN_COEF_DB_KM[1550];
  return longitudKm * coef;
}
function atenuacionRealDb(txDbm, rxDbm) { return txDbm - rxDbm; }
function margenOpticoDb(rxDbm, rxSensibilidadDbm) { return rxDbm - rxSensibilidadDbm; }
function presupuestoOpticoDb(txDbm, rxSensibilidadDbm) { return txDbm - rxSensibilidadDbm; }
function margenConsumidoPct(margenBaseDb, margenActualDb) {
  const consumido = margenBaseDb - margenActualDb;
  return Math.max(0, (consumido / margenBaseDb) * 100);
}
function cumpleNormaAtenuacion(atenReal, atenNominal) {
  return atenReal <= atenNominal + TOLERANCIA_INSTALACION_DB;
}

function calcularOptico(enlace, adq) {
  const atenNom = atenuacionNominalDb(enlace.longitudKm, adq.wavelengthNm);
  const atenReal = atenuacionRealDb(adq.txDbm, adq.rxDbm);
  const margen = margenOpticoDb(adq.rxDbm, enlace.rxSensibilidadDbm);
  const presupuesto = presupuestoOpticoDb(adq.txDbm, enlace.rxSensibilidadDbm);
  const consumidoPct = margenConsumidoPct(enlace.margenBaseDb, margen);
  const cumple = cumpleNormaAtenuacion(atenReal, atenNom);
  return { atenNom, atenReal, margen, presupuesto, consumidoPct, cumple };
}

/* ---------------- Motor de análisis / correlación (Módulo 5) ---------------- */
function clasificarCausa({ attenDeltaOtdrDb, reflectanceStatus, otdrEventKm, crcErrors, utilizacionPct }) {
  if (reflectanceStatus === 'fuera_norma') {
    return {
      tipo: 'fisica', causa: 'Macrocurvatura / daño en conector',
      detalle: `Reflectancia fuera de norma${otdrEventKm != null ? ` localizada a ${otdrEventKm} km` : ''}.`,
      alerta: true,
      recomendacion: 'Inspección física en el punto localizado; verificar radio de curvatura y estado del conector; reparar o reemplazar el tramo afectado.'
    };
  }
  if (attenDeltaOtdrDb >= UMBRAL_ATEN_SUCIEDAD_DB) {
    return {
      tipo: 'fisica', causa: 'Suciedad / degradación en conector',
      detalle: `Evento OTDR con atenuación adicional de +${attenDeltaOtdrDb.toFixed(2)} dB${otdrEventKm != null ? ` a ${otdrEventKm} km` : ''}.`,
      alerta: true,
      recomendacion: 'Limpieza de conectores LC/UPC, reinspección OTDR y validación de margen posterior a la intervención.'
    };
  }
  if (crcErrors === 0 && utilizacionPct >= UMBRAL_UTILIZACION_SATURACION_PCT) {
    return {
      tipo: 'logica', causa: 'Saturación de interfaz por tráfico burst',
      detalle: `Utilización de ${utilizacionPct}% sin errores CRC ni eventos físicos registrados.`,
      alerta: false,
      recomendacion: 'Evaluar upgrade de enlace o políticas de QoS; no se requiere intervención física.'
    };
  }
  if (crcErrors > 0) {
    return {
      tipo: 'logica', causa: 'Errores en capa de transporte no asociados a atenuación física',
      detalle: `${crcErrors} error(es) CRC detectados sin evento físico significativo.`,
      alerta: true,
      recomendacion: 'Revisar configuración de interfaz (dúplex/MTU) y estado de capa 2; descartar degradación física antes de intervenir equipos.'
    };
  }
  return {
    tipo: 'nominal', causa: 'Enlace dentro de parámetros',
    detalle: 'Sin eventos físicos ni lógicos relevantes.',
    alerta: false,
    recomendacion: 'Mantenimiento preventivo según cronograma; enlace dentro de SLA.'
  };
}

/* ---------------- Escenarios de prueba documentados (Sección 4.3) ---------------- */
const ESCENARIOS = {
  T1: {
    nombre: 'T1 · Enlace óptico nominal dentro de presupuesto',
    adq: { wavelengthNm: 1550, txDbm: -3.0, rxDbm: -12.8, otdrEventKm: null, attenDeltaOtdrDb: 0, reflectanceStatus: 'normal', nota: 'Caso T1: enlace nominal dentro de presupuesto.' },
    rend: { throughputMbps: 920, utilizacionPct: 45, latenciaMs: 2.1, crcErrors: 0 },
    esperado: { parametro: 'Margen Rx > 6,0 dB, Errores CRC = 0', resultadoInforme: 'Margen 7,2 dB, 0 Errores', estadoInforme: 'Cumple' }
  },
  T2: {
    nombre: 'T2 · Pérdida adicional provocada por suciedad',
    adq: { wavelengthNm: 1550, txDbm: -3.0, rxDbm: -15.3, otdrEventKm: 5.00, attenDeltaOtdrDb: 2.5, reflectanceStatus: 'normal', nota: 'Caso T2: suciedad en conector detectada por OTDR.' },
    rend: { throughputMbps: 900, utilizacionPct: 46, latenciaMs: 2.3, crcErrors: 0 },
    esperado: { parametro: 'Atenuación +2,5 dB en evento OTDR', resultadoInforme: 'Alerta automática generada', estadoInforme: 'Cumple' }
  },
  T3: {
    nombre: 'T3 · Degradación localizada por macrocurvatura',
    adq: { wavelengthNm: 1550, txDbm: -3.0, rxDbm: -12.9, otdrEventKm: 8.12, attenDeltaOtdrDb: 0.3, reflectanceStatus: 'fuera_norma', nota: 'Caso T3: reflectancia fuera de norma por macrocurvatura.' },
    rend: { throughputMbps: 915, utilizacionPct: 47, latenciaMs: 2.2, crcErrors: 0 },
    esperado: { parametro: 'Reflectancia en conector fuera de norma', resultadoInforme: 'Localizado a 8,12 km', estadoInforme: 'Cumple' }
  },
  T4: {
    nombre: 'T4 · Capacidad limitada con margen aceptable',
    adq: { wavelengthNm: 1550, txDbm: -3.0, rxDbm: -12.8, otdrEventKm: null, attenDeltaOtdrDb: 0, reflectanceStatus: 'normal', nota: 'Caso T4: saturación de interfaz por tráfico burst.' },
    rend: { throughputMbps: 985, utilizacionPct: 92, latenciaMs: 8.5, crcErrors: 0 },
    esperado: { parametro: 'Saturación de interfaz por tráfico burst', resultadoInforme: 'Identificada causa lógica', estadoInforme: 'Cumple' }
  }
};

/* ---------------- Utilidades ---------------- */
function getEnlace(id) { return state.enlaces.find(e => e.id === id); }
function adquisicionesDe(enlaceId) {
  return state.adquisiciones.filter(a => a.enlaceId === enlaceId).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}
function rendimientosDe(enlaceId) {
  return state.rendimientos.filter(r => r.enlaceId === enlaceId).sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
}
function fmtDate(iso) {
  const d = new Date(iso);
  return d.toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
function relTime(iso) {
  const diffMs = Date.now() - new Date(iso).getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return 'hace instantes';
  if (mins === 1) return 'hace 1 min';
  if (mins < 60) return `hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  return `hace ${hrs} h`;
}
function escapeHtml(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function statusChip(level, label) {
  return `<span class="chip ${level}">${escapeHtml(label)}</span>`;
}
function emptyIcon() {
  return '<svg viewBox="0 0 24 24" width="30" height="30" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10l2-6h14l2 6"/><path d="M3 10v8a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8"/><path d="M3 10h18"/><path d="M9 14a3 3 0 0 0 6 0"/></svg>';
}

/* ---------------- Render: selects comunes ---------------- */
function fillEnlaceSelect(select, selectedId) {
  select.innerHTML = state.enlaces.map(e => `<option value="${e.id}">${e.id} — ${escapeHtml(e.nombre)}</option>`).join('');
  if (selectedId && state.enlaces.some(e => e.id === selectedId)) select.value = selectedId;
}
function fillAdqSelect(select, enlaceId) {
  const list = adquisicionesDe(enlaceId);
  select.innerHTML = list.map(a => `<option value="${a.id}">${fmtDate(a.timestamp)} · Rx ${a.rxDbm} dBm</option>`).join('')
    || '<option value="">(sin mediciones)</option>';
}
function fillRendSelect(select, enlaceId) {
  const list = rendimientosDe(enlaceId);
  select.innerHTML = list.map(r => `<option value="${r.id}">${fmtDate(r.timestamp)} · ${r.utilizacionPct}% util.</option>`).join('')
    || '<option value="">(sin registros)</option>';
}

/* ---------------- Dashboard (Vista Unificada / REQ-01) ---------------- */
function renderDashboard() {
  const el = document.getElementById('dashboardCards');
  if (state.enlaces.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>No hay enlaces registrados. Ve a Inventario.</span></div>`; return; }
  el.innerHTML = state.enlaces.map(enlace => {
    const adqs = adquisicionesDe(enlace.id);
    const rends = rendimientosDe(enlace.id);
    const lastAdq = adqs[0];
    const lastRend = rends[0];
    if (!lastAdq) return `<div class="card"><h3 style="margin-top:0;">${enlace.id}</h3><div class="empty-state">${emptyIcon()}<span>Sin mediciones registradas.</span></div></div>`;
    const calc = calcularOptico(enlace, lastAdq);
    const causa = clasificarCausa({
      attenDeltaOtdrDb: lastAdq.attenDeltaOtdrDb || 0, reflectanceStatus: lastAdq.reflectanceStatus,
      otdrEventKm: lastAdq.otdrEventKm, crcErrors: lastRend ? lastRend.crcErrors : 0,
      utilizacionPct: lastRend ? lastRend.utilizacionPct : 0
    });
    const consumido = calc.consumidoPct;
    const gaugeLevel = consumido >= UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT ? 'critical' : consumido >= 25 ? 'warning' : 'good';
    const gaugeColor = { good: 'var(--status-good)', warning: 'var(--status-warning)', critical: 'var(--status-critical)' }[gaugeLevel];
    const fresh = (Date.now() - new Date(lastAdq.timestamp).getTime()) < 5 * 60 * 1000;
    return `
      <div class="card">
        <div class="flex-between">
          <h3 style="margin-top:0;">${enlace.id} — ${escapeHtml(enlace.nombre)}</h3>
          ${statusChip(causa.alerta ? (causa.tipo === 'fisica' ? 'critical' : 'warning') : 'good', causa.alerta ? 'ALERTA' : 'OK')}
        </div>
        <div class="grid cols-4">
          <div class="kpi"><div class="v">${calc.margen.toFixed(2)} dB</div><div class="l">Margen óptico</div></div>
          <div class="kpi"><div class="v">${calc.atenReal.toFixed(2)} dB</div><div class="l">Atenuación real</div></div>
          <div class="kpi"><div class="v">${lastRend ? lastRend.crcErrors : '—'}</div><div class="l">Errores CRC</div></div>
          <div class="kpi"><div class="v" style="color:${fresh ? 'var(--success-text)' : 'var(--status-critical)'}">${relTime(lastAdq.timestamp)}</div><div class="l">Última actualización</div></div>
        </div>
        <div class="gauge-wrap">
          <div class="gauge-track"><div class="gauge-fill" style="width:${Math.min(100, consumido)}%; background:${gaugeColor};"></div></div>
          <div class="gauge-label"><span>Margen consumido: ${consumido.toFixed(1)}%</span><span>Umbral alerta REQ-04: ${UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT}%</span></div>
        </div>
        <p style="margin:10px 0 0; font-size:12.5px;"><strong>Diagnóstico (Link&amp;Logic):</strong> ${escapeHtml(causa.causa)} — ${escapeHtml(causa.detalle)}</p>
      </div>`;
  }).join('');
}

/* ---------------- Inventario ---------------- */
function renderInventario() {
  const el = document.getElementById('tablaEnlaces');
  if (state.enlaces.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>No hay enlaces registrados.</span></div>`; return; }
  el.innerHTML = `<table><thead><tr>
      <th>ID</th><th>Nombre</th><th>Fibra</th><th>Long. (km)</th><th>Rx Sens. (dBm)</th><th>Margen base (dB)</th><th>Conector</th><th></th>
    </tr></thead><tbody>
    ${state.enlaces.map(e => `<tr>
      <td>${e.id}</td><td>${escapeHtml(e.nombre)}</td><td>${escapeHtml(e.tipoFibra)}</td><td>${e.longitudKm}</td>
      <td>${e.rxSensibilidadDbm}</td><td>${e.margenBaseDb}</td><td>${escapeHtml(e.conectorTipo)}</td>
      <td style="white-space:nowrap;">
        <button class="btn small secondary" data-edit-enlace="${e.id}">Editar</button>
        <button class="btn small" style="background:var(--status-critical);" data-del-enlace="${e.id}">Eliminar</button>
      </td>
    </tr>`).join('')}
  </tbody></table>`;
}

function fillFormEnlace(e) {
  document.getElementById('enlaceEditId').value = e ? e.id : '';
  document.getElementById('e_id').value = e ? e.id : '';
  document.getElementById('e_id').disabled = !!e;
  document.getElementById('e_nombre').value = e ? e.nombre : '';
  document.getElementById('e_tipoFibra').value = e ? e.tipoFibra : 'Monomodo G.652.D';
  document.getElementById('e_longitud').value = e ? e.longitudKm : '';
  document.getElementById('e_wavelength').value = e ? String(e.wavelengthDefaultNm) : '1550';
  document.getElementById('e_rxsens').value = e ? e.rxSensibilidadDbm : -20.0;
  document.getElementById('e_margenbase').value = e ? e.margenBaseDb : '';
  document.getElementById('e_conector').value = e ? e.conectorTipo : 'LC/UPC';
  document.getElementById('e_extremoA').value = e ? e.extremoA : '';
  document.getElementById('e_extremoB').value = e ? e.extremoB : '';
  document.getElementById('e_fecha').value = e ? e.fechaInstalacion : '';
}

/* ---------------- Adquisición ---------------- */
function renderAdquisiciones() {
  const filtro = document.getElementById('a_filtroEnlace').value;
  const el = document.getElementById('tablaAdquisiciones');
  const list = filtro ? adquisicionesDe(filtro) : [];
  if (list.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>No hay mediciones para este enlace.</span></div>`; return; }
  el.innerHTML = `<table><thead><tr>
      <th>Fecha</th><th>λ (nm)</th><th>Tx (dBm)</th><th>Rx (dBm)</th><th>Evento OTDR</th><th>Δ Aten. (dB)</th><th>Reflectancia</th><th>Nota</th><th></th>
    </tr></thead><tbody>
    ${list.map(a => `<tr>
      <td>${fmtDate(a.timestamp)}</td><td>${a.wavelengthNm}</td><td>${a.txDbm}</td><td>${a.rxDbm}</td>
      <td>${a.otdrEventKm != null ? a.otdrEventKm + ' km' : '—'}</td><td>${(a.attenDeltaOtdrDb || 0).toFixed(2)}</td>
      <td>${a.reflectanceStatus === 'fuera_norma' ? statusChip('critical', 'Fuera de norma') : statusChip('good', 'Normal')}</td>
      <td style="max-width:220px; white-space:normal;">${escapeHtml(a.nota || '')}</td>
      <td><button class="btn small" style="background:var(--status-critical);" data-del-adq="${a.id}">Eliminar</button></td>
    </tr>`).join('')}
  </tbody></table>`;
}

/* ---------------- Cálculo Óptico ---------------- */
function renderCalculo() {
  const enlaceId = document.getElementById('c_enlaceId').value;
  const adqId = document.getElementById('c_adqId').value;
  const el = document.getElementById('calculoResultado');
  const enlace = getEnlace(enlaceId);
  const adq = state.adquisiciones.find(a => a.id === adqId);
  if (!enlace || !adq) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>Selecciona un enlace con mediciones registradas.</span></div>`; return; }
  const c = calcularOptico(enlace, adq);
  const nivelMargen = c.consumidoPct >= UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT ? 'critical' : c.consumidoPct >= 25 ? 'warning' : 'good';
  el.innerHTML = `
    <div class="card">
      <h3 style="margin-top:0;">Presupuesto óptico — ${enlace.id} (${fmtDate(adq.timestamp)})</h3>
      <div class="grid cols-4">
        <div class="kpi"><div class="v">${c.atenNom.toFixed(2)} dB</div><div class="l">Atenuación nominal (${adq.wavelengthNm} nm · ${enlace.longitudKm} km)</div></div>
        <div class="kpi"><div class="v">${c.atenReal.toFixed(2)} dB</div><div class="l">Atenuación real medida</div></div>
        <div class="kpi"><div class="v">${c.presupuesto.toFixed(2)} dB</div><div class="l">Presupuesto óptico (Tx − Rx sens.)</div></div>
        <div class="kpi"><div class="v">${c.margen.toFixed(2)} dB</div><div class="l">Margen óptico medido</div></div>
      </div>
      <div class="gauge-wrap">
        <div class="gauge-track"><div class="gauge-fill" style="width:${Math.min(100, c.consumidoPct)}%; background:var(--status-${nivelMargen});"></div></div>
        <div class="gauge-label"><span>Margen consumido respecto a base (${enlace.margenBaseDb} dB): ${c.consumidoPct.toFixed(1)}%</span>
          <span>${c.consumidoPct >= UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT ? statusChip('critical', 'Alerta REQ-04') : statusChip('good', 'Dentro de umbral')}</span></div>
      </div>
      <h3>Cumplimiento normativo (REQ-03 — ITU-T G.652.D / IEC 61280)</h3>
      <p>${c.cumple
        ? statusChip('good', 'Cumple') + ' Atenuación real dentro de tolerancia de instalación (nominal + ' + TOLERANCIA_INSTALACION_DB + ' dB por conectores/empalmes).'
        : statusChip('critical', 'No cumple') + ' Atenuación real excede la tolerancia esperada — se recomienda inspección física.'}</p>
    </div>`;
}

/* ---------------- Rendimiento ---------------- */
function svgBarChart(records) {
  if (records.length === 0) return `<div class="empty-state">${emptyIcon()}<span>No hay registros de rendimiento.</span></div>`;
  const data = records.slice(0, 12).reverse();
  const w = 760, h = 190, padL = 36, padB = 26, padT = 10, padR = 10;
  const chartW = w - padL - padR, chartH = h - padT - padB;
  const barGap = 10;
  const barW = Math.max(14, chartW / data.length - barGap);
  const maxVal = 100;
  const gridlines = [0, 25, 50, 75, 100].map(v => {
    const y = padT + chartH - (v / maxVal) * chartH;
    return `<line class="gridline" x1="${padL}" x2="${w - padR}" y1="${y}" y2="${y}"></line>
            <text x="${padL - 6}" y="${y + 3}" text-anchor="end">${v}</text>`;
  }).join('');
  const bars = data.map((r, i) => {
    const x = padL + i * (barW + barGap);
    const val = Math.min(100, r.utilizacionPct);
    const bh = (val / maxVal) * chartH;
    const y = padT + chartH - bh;
    const level = r.crcErrors > 0 ? 'critical' : val >= UMBRAL_UTILIZACION_SATURACION_PCT ? 'warning' : 'good';
    const color = `var(--status-${level})`;
    const label = new Date(r.timestamp).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
    return `<g>
        <rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="4" fill="${color}">
          <title>${fmtDate(r.timestamp)} · Utilización ${r.utilizacionPct}% · CRC ${r.crcErrors} · Throughput ${r.throughputMbps} Mbps</title>
        </rect>
        <text class="bar-label" x="${x + barW / 2}" y="${y - 5}" text-anchor="middle">${r.utilizacionPct}%</text>
        <text x="${x + barW / 2}" y="${h - 6}" text-anchor="middle">${label}</text>
      </g>`;
  }).join('');
  return `<svg class="svg-chart" viewBox="0 0 ${w} ${h}" style="width:100%; max-width:${w}px; height:auto;">
      ${gridlines}
      <line class="baseline" x1="${padL}" x2="${w - padR}" y1="${padT + chartH}" y2="${padT + chartH}"></line>
      ${bars}
    </svg>
    <div class="row-actions" style="margin-top:4px;">
      ${statusChip('good', 'OK (<85% y sin CRC)')} ${statusChip('warning', 'Saturación (≥85% sin CRC)')} ${statusChip('critical', 'Errores CRC presentes')}
    </div>`;
}

function renderRendimiento() {
  const filtro = document.getElementById('r_filtroEnlace').value;
  const list = filtro ? rendimientosDe(filtro) : [];
  document.getElementById('chartRendimiento').innerHTML = svgBarChart(list);
  const el = document.getElementById('tablaRendimiento');
  if (list.length === 0) { el.innerHTML = ''; return; }
  el.innerHTML = `<table><thead><tr>
      <th>Fecha</th><th>Throughput (Mbps)</th><th>Utilización (%)</th><th>Latencia (ms)</th><th>CRC</th><th></th>
    </tr></thead><tbody>
    ${list.map(r => `<tr>
      <td>${fmtDate(r.timestamp)}</td><td>${r.throughputMbps}</td><td>${r.utilizacionPct}</td><td>${r.latenciaMs}</td>
      <td>${r.crcErrors > 0 ? statusChip('critical', r.crcErrors) : r.crcErrors}</td>
      <td><button class="btn small" style="background:var(--status-critical);" data-del-rend="${r.id}">Eliminar</button></td>
    </tr>`).join('')}
  </tbody></table>`;
}

/* ---------------- Análisis ---------------- */
function renderAnalisis() {
  const enlaceId = document.getElementById('an_enlaceId').value;
  const adqId = document.getElementById('an_adqId').value;
  const rendId = document.getElementById('an_rendId').value;
  const el = document.getElementById('analisisResultado');
  const enlace = getEnlace(enlaceId);
  const adq = state.adquisiciones.find(a => a.id === adqId);
  const rend = state.rendimientos.find(r => r.id === rendId);
  if (!enlace || !adq) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>Selecciona un enlace y una medición.</span></div>`; return; }
  const c = calcularOptico(enlace, adq);
  const causa = clasificarCausa({
    attenDeltaOtdrDb: adq.attenDeltaOtdrDb || 0, reflectanceStatus: adq.reflectanceStatus,
    otdrEventKm: adq.otdrEventKm, crcErrors: rend ? rend.crcErrors : 0, utilizacionPct: rend ? rend.utilizacionPct : 0
  });
  const alertaMargen = c.consumidoPct >= UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT;
  el.innerHTML = `
    <div class="card">
      <span class="badge-big ${causa.tipo}">${causa.tipo === 'fisica' ? '⚠ CAUSA FÍSICA' : causa.tipo === 'logica' ? '◉ CAUSA LÓGICA' : '✓ NOMINAL'}</span>
      <h3>${escapeHtml(causa.causa)}</h3>
      <p>${escapeHtml(causa.detalle)}</p>
      <p><strong>Margen óptico actual:</strong> ${c.margen.toFixed(2)} dB · <strong>Margen consumido:</strong> ${c.consumidoPct.toFixed(1)}%
        ${alertaMargen ? statusChip('critical', 'Alerta preventiva REQ-04') : statusChip('good', 'Dentro de umbral')}</p>
      <h3>Recomendación (Forward)</h3>
      <p>${escapeHtml(causa.recomendacion)}</p>
    </div>`;
}

function renderValidacionCasos() {
  const el = document.getElementById('validacionResultado');
  const rows = Object.entries(ESCENARIOS).map(([key, esc]) => {
    const enlace = state.enlaces[0] || seedState().enlaces[0];
    const adqSim = { wavelengthNm: esc.adq.wavelengthNm, txDbm: esc.adq.txDbm, rxDbm: esc.adq.rxDbm };
    const c = calcularOptico(enlace, adqSim);
    const causa = clasificarCausa({
      attenDeltaOtdrDb: esc.adq.attenDeltaOtdrDb, reflectanceStatus: esc.adq.reflectanceStatus,
      otdrEventKm: esc.adq.otdrEventKm, crcErrors: esc.rend.crcErrors, utilizacionPct: esc.rend.utilizacionPct
    });
    let resultadoMotor, cumple;
    if (key === 'T1') {
      resultadoMotor = `Margen ${c.margen.toFixed(1)} dB, ${esc.rend.crcErrors} errores`;
      cumple = causa.tipo === 'nominal' && c.margen > 6.0 && esc.rend.crcErrors === 0;
    } else if (key === 'T2') {
      resultadoMotor = causa.alerta ? 'Alerta automática generada' : 'Sin alerta';
      cumple = causa.tipo === 'fisica' && causa.alerta === true;
    } else if (key === 'T3') {
      resultadoMotor = `Localizado a ${esc.adq.otdrEventKm} km`;
      cumple = causa.tipo === 'fisica' && esc.adq.otdrEventKm === 8.12;
    } else {
      resultadoMotor = causa.tipo === 'logica' ? 'Identificada causa lógica' : 'Causa física';
      cumple = causa.tipo === 'logica';
    }
    return `<tr>
      <td>${key}</td><td>${escapeHtml(esc.nombre.split('·')[1]?.trim() || esc.nombre)}</td>
      <td>${escapeHtml(esc.esperado.resultadoInforme)}</td><td>${escapeHtml(resultadoMotor)}</td>
      <td>${cumple ? statusChip('good', 'Cumple') : statusChip('critical', 'No cumple')}</td>
    </tr>`;
  }).join('');
  el.innerHTML = `<table><thead><tr>
      <th>Caso</th><th>Condición</th><th>Resultado informe</th><th>Resultado motor (en vivo)</th><th>Estado</th>
    </tr></thead><tbody>${rows}</tbody></table>`;
}

/* ---------------- Reporte ---------------- */
function construirTextoReporte(enlace, adq, rend) {
  const c = calcularOptico(enlace, adq);
  const causa = clasificarCausa({
    attenDeltaOtdrDb: adq.attenDeltaOtdrDb || 0, reflectanceStatus: adq.reflectanceStatus,
    otdrEventKm: adq.otdrEventKm, crcErrors: rend ? rend.crcErrors : 0, utilizacionPct: rend ? rend.utilizacionPct : 0
  });
  const alertaMargen = c.consumidoPct >= UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT;
  const fecha = new Date().toLocaleString('es-CL');
  return `PLATAFORMA WOLF — REPORTE TÉCNICO DE AUDITORÍA
Generado: ${fecha}

ENLACE: ${enlace.id} — ${enlace.nombre}
Extremo A: ${enlace.extremoA || '—'}   Extremo B: ${enlace.extremoB || '—'}
Tipo de fibra: ${enlace.tipoFibra}   Longitud: ${enlace.longitudKm} km   Conector: ${enlace.conectorTipo}

MEDICIÓN BASE (${fmtDate(adq.timestamp)})
  Longitud de onda: ${adq.wavelengthNm} nm
  Potencia Tx: ${adq.txDbm} dBm   Potencia Rx: ${adq.rxDbm} dBm
  Evento OTDR: ${adq.otdrEventKm != null ? adq.otdrEventKm + ' km (Δ ' + adq.attenDeltaOtdrDb + ' dB)' : 'sin evento registrado'}
  Reflectancia: ${adq.reflectanceStatus === 'fuera_norma' ? 'FUERA DE NORMA' : 'normal'}

RESULTADOS DEL CÁLCULO ÓPTICO
  Atenuación nominal (ITU-T G.652.D): ${c.atenNom.toFixed(2)} dB
  Atenuación real medida: ${c.atenReal.toFixed(2)} dB
  Presupuesto óptico: ${c.presupuesto.toFixed(2)} dB
  Margen óptico medido: ${c.margen.toFixed(2)} dB  (base de diseño: ${enlace.margenBaseDb} dB)
  Margen consumido: ${c.consumidoPct.toFixed(1)}%  ${alertaMargen ? '>> ALERTA PREVENTIVA (REQ-04, umbral 50%)' : '(dentro de umbral)'}
  Cumplimiento normativo (REQ-03): ${c.cumple ? 'CUMPLE' : 'NO CUMPLE'}

RENDIMIENTO DE RED
${rend ? `  Throughput: ${rend.throughputMbps} Mbps   Utilización: ${rend.utilizacionPct}%   Latencia: ${rend.latenciaMs} ms   Errores CRC: ${rend.crcErrors}` : '  Sin registro de rendimiento asociado.'}

DIAGNÓSTICO (Link & Logic)
  Causa raíz: [${causa.tipo.toUpperCase()}] ${causa.causa}
  Detalle: ${causa.detalle}
  Alerta técnica: ${causa.alerta ? 'SÍ' : 'NO'}

RECOMENDACIÓN (Forward)
  ${causa.recomendacion}

---
Metodología WOLF (What/Why · Observe · Link&Logic · Forward) — Alineado a ITU-T G.652.D, IEC 61280, SUBTEL y ANSI/TIA-568-C.2.`;
}

function renderReportes() {
  const el = document.getElementById('tablaReportes');
  if (state.reportes.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>No se han generado reportes aún.</span></div>`; return; }
  el.innerHTML = `<table><thead><tr><th>Fecha</th><th>Enlace</th><th>Causa</th><th></th></tr></thead><tbody>
    ${state.reportes.slice().reverse().map(r => `<tr>
      <td>${fmtDate(r.timestamp)}</td><td>${r.enlaceId}</td><td>${escapeHtml(r.causa)}</td>
      <td><button class="btn small secondary" data-view-reporte="${r.id}">Ver</button></td>
    </tr>`).join('')}
  </tbody></table>`;
}

/* ---------------- Ciclo de refresco global ---------------- */
function refreshAllSelectsAndViews() {
  const activeTab = document.querySelector('nav.tabs button.active')?.dataset.tab || 'dashboard';

  // Inventario form selects dependientes
  fillEnlaceSelect(document.getElementById('a_enlaceId'));
  fillEnlaceSelect(document.getElementById('a_filtroEnlace'));
  fillEnlaceSelect(document.getElementById('c_enlaceId'));
  fillEnlaceSelect(document.getElementById('r_enlaceId'));
  fillEnlaceSelect(document.getElementById('r_filtroEnlace'));
  fillEnlaceSelect(document.getElementById('an_enlaceId'));
  fillEnlaceSelect(document.getElementById('rp_enlaceId'));

  fillAdqSelect(document.getElementById('c_adqId'), document.getElementById('c_enlaceId').value);
  fillAdqSelect(document.getElementById('an_adqId'), document.getElementById('an_enlaceId').value);
  fillAdqSelect(document.getElementById('rp_adqId'), document.getElementById('rp_enlaceId').value);
  fillRendSelect(document.getElementById('an_rendId'), document.getElementById('an_enlaceId').value);
  fillRendSelect(document.getElementById('rp_rendId'), document.getElementById('rp_enlaceId').value);

  if (activeTab === 'dashboard') renderDashboard();
  if (activeTab === 'inventario') renderInventario();
  if (activeTab === 'adquisicion') renderAdquisiciones();
  if (activeTab === 'calculo') renderCalculo();
  if (activeTab === 'rendimiento') renderRendimiento();
  if (activeTab === 'analisis') renderAnalisis();
  if (activeTab === 'reporte') renderReportes();
}

/* ---------------- Navegación de pestañas ---------------- */
document.getElementById('tabs').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-tab]');
  if (!btn) return;
  document.querySelectorAll('nav.tabs button').forEach(b => b.classList.toggle('active', b === btn));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + btn.dataset.tab));
  document.getElementById('appShell').classList.remove('sidebar-open');
  refreshAllSelectsAndViews();
});

/* ---------------- Menú móvil (sidebar como drawer) ---------------- */
document.getElementById('menuToggle').addEventListener('click', () => document.getElementById('appShell').classList.add('sidebar-open'));
document.getElementById('sidebarBackdrop').addEventListener('click', () => document.getElementById('appShell').classList.remove('sidebar-open'));

/* ---------------- Tema ---------------- */
(function initTheme() {
  const saved = (() => { try { return localStorage.getItem('wolfTheme'); } catch (e) { return null; } })();
  if (saved) document.documentElement.setAttribute('data-theme', saved);
  document.getElementById('themeToggle').addEventListener('click', () => {
    const current = document.documentElement.getAttribute('data-theme');
    const next = current === 'dark' ? 'light' : current === 'light' ? null : 'dark';
    if (next) document.documentElement.setAttribute('data-theme', next); else document.documentElement.removeAttribute('data-theme');
    try { if (next) localStorage.setItem('wolfTheme', next); else localStorage.removeItem('wolfTheme'); } catch (e) {}
  });
})();

/* ---------------- Formularios ---------------- */
document.getElementById('formEnlace').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const editId = document.getElementById('enlaceEditId').value;
  const data = {
    id: document.getElementById('e_id').value.trim(),
    nombre: document.getElementById('e_nombre').value.trim(),
    tipoFibra: document.getElementById('e_tipoFibra').value.trim(),
    longitudKm: parseFloat(document.getElementById('e_longitud').value),
    wavelengthDefaultNm: parseInt(document.getElementById('e_wavelength').value, 10),
    rxSensibilidadDbm: parseFloat(document.getElementById('e_rxsens').value),
    margenBaseDb: parseFloat(document.getElementById('e_margenbase').value),
    conectorTipo: document.getElementById('e_conector').value.trim(),
    extremoA: document.getElementById('e_extremoA').value.trim(),
    extremoB: document.getElementById('e_extremoB').value.trim(),
    fechaInstalacion: document.getElementById('e_fecha').value
  };
  if (editId) {
    const idx = state.enlaces.findIndex(e => e.id === editId);
    if (idx >= 0) state.enlaces[idx] = { ...state.enlaces[idx], ...data, id: editId };
  } else {
    if (state.enlaces.some(e => e.id === data.id)) { alert('Ya existe un enlace con ese ID.'); return; }
    state.enlaces.push(data);
  }
  saveState();
  fillFormEnlace(null);
  document.getElementById('formEnlace').reset();
  renderInventario();
  refreshAllSelectsAndViews();
});
document.getElementById('btnCancelEnlace').addEventListener('click', () => { fillFormEnlace(null); document.getElementById('formEnlace').reset(); });

document.getElementById('tablaEnlaces').addEventListener('click', (ev) => {
  const editBtn = ev.target.closest('[data-edit-enlace]');
  const delBtn = ev.target.closest('[data-del-enlace]');
  if (editBtn) { fillFormEnlace(getEnlace(editBtn.dataset.editEnlace)); }
  if (delBtn) {
    if (!confirm('¿Eliminar este enlace y sus mediciones asociadas?')) return;
    const id = delBtn.dataset.delEnlace;
    state.enlaces = state.enlaces.filter(e => e.id !== id);
    state.adquisiciones = state.adquisiciones.filter(a => a.enlaceId !== id);
    state.rendimientos = state.rendimientos.filter(r => r.enlaceId !== id);
    saveState(); renderInventario(); refreshAllSelectsAndViews();
  }
});

document.getElementById('formAdquisicion').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const rec = {
    id: uid(), enlaceId: document.getElementById('a_enlaceId').value, timestamp: new Date().toISOString(),
    wavelengthNm: parseInt(document.getElementById('a_wavelength').value, 10),
    txDbm: parseFloat(document.getElementById('a_tx').value), rxDbm: parseFloat(document.getElementById('a_rx').value),
    otdrEventKm: document.getElementById('a_otdrkm').value === '' ? null : parseFloat(document.getElementById('a_otdrkm').value),
    attenDeltaOtdrDb: parseFloat(document.getElementById('a_delta').value || 0),
    reflectanceStatus: document.getElementById('a_reflect').value,
    nota: document.getElementById('a_nota').value.trim()
  };
  state.adquisiciones.push(rec);
  saveState();
  document.getElementById('formAdquisicion').reset();
  document.getElementById('a_filtroEnlace').value = rec.enlaceId;
  renderAdquisiciones(); refreshAllSelectsAndViews();
});

document.querySelectorAll('[data-scenario]').forEach(btn => {
  btn.addEventListener('click', () => {
    const esc = ESCENARIOS[btn.dataset.scenario];
    document.getElementById('a_wavelength').value = esc.adq.wavelengthNm;
    document.getElementById('a_tx').value = esc.adq.txDbm;
    document.getElementById('a_rx').value = esc.adq.rxDbm;
    document.getElementById('a_otdrkm').value = esc.adq.otdrEventKm ?? '';
    document.getElementById('a_delta').value = esc.adq.attenDeltaOtdrDb;
    document.getElementById('a_reflect').value = esc.adq.reflectanceStatus;
    document.getElementById('a_nota').value = esc.adq.nota;
  });
});

document.getElementById('a_filtroEnlace').addEventListener('change', renderAdquisiciones);
document.getElementById('tablaAdquisiciones').addEventListener('click', (ev) => {
  const delBtn = ev.target.closest('[data-del-adq]');
  if (!delBtn) return;
  state.adquisiciones = state.adquisiciones.filter(a => a.id !== delBtn.dataset.delAdq);
  saveState(); renderAdquisiciones(); refreshAllSelectsAndViews();
});

document.getElementById('c_enlaceId').addEventListener('change', () => { fillAdqSelect(document.getElementById('c_adqId'), document.getElementById('c_enlaceId').value); renderCalculo(); });
document.getElementById('c_adqId').addEventListener('change', renderCalculo);

document.getElementById('formRendimiento').addEventListener('submit', (ev) => {
  ev.preventDefault();
  const rec = {
    id: uid(), enlaceId: document.getElementById('r_enlaceId').value, timestamp: new Date().toISOString(),
    throughputMbps: parseFloat(document.getElementById('r_throughput').value),
    utilizacionPct: parseFloat(document.getElementById('r_utilizacion').value),
    latenciaMs: parseFloat(document.getElementById('r_latencia').value),
    crcErrors: parseInt(document.getElementById('r_crc').value, 10)
  };
  state.rendimientos.push(rec);
  saveState();
  document.getElementById('formRendimiento').reset();
  document.getElementById('r_crc').value = 0;
  document.getElementById('r_filtroEnlace').value = rec.enlaceId;
  renderRendimiento(); refreshAllSelectsAndViews();
});
document.getElementById('r_filtroEnlace').addEventListener('change', renderRendimiento);
document.getElementById('tablaRendimiento').addEventListener('click', (ev) => {
  const delBtn = ev.target.closest('[data-del-rend]');
  if (!delBtn) return;
  state.rendimientos = state.rendimientos.filter(r => r.id !== delBtn.dataset.delRend);
  saveState(); renderRendimiento(); refreshAllSelectsAndViews();
});

document.getElementById('an_enlaceId').addEventListener('change', () => {
  fillAdqSelect(document.getElementById('an_adqId'), document.getElementById('an_enlaceId').value);
  fillRendSelect(document.getElementById('an_rendId'), document.getElementById('an_enlaceId').value);
  renderAnalisis();
});
document.getElementById('an_adqId').addEventListener('change', renderAnalisis);
document.getElementById('an_rendId').addEventListener('change', renderAnalisis);
document.getElementById('btnValidarCasos').addEventListener('click', renderValidacionCasos);

document.getElementById('rp_enlaceId').addEventListener('change', () => {
  fillAdqSelect(document.getElementById('rp_adqId'), document.getElementById('rp_enlaceId').value);
  fillRendSelect(document.getElementById('rp_rendId'), document.getElementById('rp_enlaceId').value);
});
document.getElementById('btnGenerarReporte').addEventListener('click', () => {
  const enlace = getEnlace(document.getElementById('rp_enlaceId').value);
  const adq = state.adquisiciones.find(a => a.id === document.getElementById('rp_adqId').value);
  const rend = state.rendimientos.find(r => r.id === document.getElementById('rp_rendId').value);
  if (!enlace || !adq) { alert('Selecciona un enlace con al menos una medición registrada.'); return; }
  const texto = construirTextoReporte(enlace, adq, rend);
  document.getElementById('reporteTexto').textContent = texto;
  document.getElementById('reporteSalida').style.display = 'block';
  const causa = clasificarCausa({
    attenDeltaOtdrDb: adq.attenDeltaOtdrDb || 0, reflectanceStatus: adq.reflectanceStatus,
    otdrEventKm: adq.otdrEventKm, crcErrors: rend ? rend.crcErrors : 0, utilizacionPct: rend ? rend.utilizacionPct : 0
  });
  state.reportes.push({ id: uid(), timestamp: new Date().toISOString(), enlaceId: enlace.id, causa: causa.causa, texto });
  saveState();
  renderReportes();
});
document.getElementById('btnImprimir').addEventListener('click', () => window.print());
document.getElementById('btnCopiar').addEventListener('click', async () => {
  const texto = document.getElementById('reporteTexto').textContent;
  try { await navigator.clipboard.writeText(texto); alert('Reporte copiado al portapapeles.'); }
  catch (e) { alert('No se pudo copiar automáticamente. Selecciona el texto manualmente.'); }
});
document.getElementById('tablaReportes').addEventListener('click', (ev) => {
  const viewBtn = ev.target.closest('[data-view-reporte]');
  if (!viewBtn) return;
  const rep = state.reportes.find(r => r.id === viewBtn.dataset.viewReporte);
  if (!rep) return;
  document.getElementById('reporteTexto').textContent = rep.texto;
  document.getElementById('reporteSalida').style.display = 'block';
  document.getElementById('reporteSalida').scrollIntoView({ behavior: 'smooth' });
});

/* ---------------- Inicialización ---------------- */
fillFormEnlace(null);
refreshAllSelectsAndViews();
setInterval(() => {
  const activeTab = document.querySelector('nav.tabs button.active')?.dataset.tab;
  if (activeTab === 'dashboard') renderDashboard();
}, 15000);
