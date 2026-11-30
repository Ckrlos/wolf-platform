const API = '/api';
let TOKEN = null;
let USER = null;

function authHeaders(json = true) {
  const h = {};
  if (json) h['Content-Type'] = 'application/json';
  if (TOKEN) h['Authorization'] = `Bearer ${TOKEN}`;
  return h;
}
async function api(path, opts = {}) {
  const res = await fetch(API + path, { ...opts, headers: { ...authHeaders(!!opts.body), ...(opts.headers || {}) } });
  if (res.status === 401) { logout(); throw new Error('Sesión expirada'); }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}));
    throw new Error(body.error || `Error ${res.status}`);
  }
  if (res.headers.get('content-type')?.includes('application/json')) return res.json();
  return res;
}

function escapeHtml(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function fmtDate(iso) { return new Date(iso).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }); }
function statusChip(level, label) { return `<span class="chip ${level}">${escapeHtml(label)}</span>`; }
function emptyIcon() { return '<svg viewBox="0 0 24 24" width="30" height="30" stroke="currentColor" fill="none" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10l2-6h14l2 6"/><path d="M3 10v8a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-8"/><path d="M3 10h18"/><path d="M9 14a3 3 0 0 0 6 0"/></svg>'; }

const UMBRAL_UTILIZACION_SATURACION_PCT = 85;
const UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT = 50;
const TOLERANCIA_INSTALACION_DB = 3.0;

/* ---------------- Sesión ---------------- */
function canWrite() { return USER && (USER.rol === 'admin' || USER.rol === 'tecnico'); }

function applyRoleUI() {
  document.querySelectorAll('.no-write-hide').forEach(el => el.style.display = canWrite() ? '' : 'none');
}

function logout() {
  TOKEN = null; USER = null;
  try { sessionStorage.removeItem('wolfToken'); } catch (e) {}
  document.getElementById('loginScreen').style.display = 'flex';
  document.getElementById('appShell').style.display = 'none';
}

document.getElementById('formLogin').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const email = document.getElementById('login_email').value.trim();
  const password = document.getElementById('login_password').value;
  const errEl = document.getElementById('loginError');
  errEl.style.display = 'none';
  try {
    const res = await fetch(API + '/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) });
    if (!res.ok) throw new Error('Credenciales inválidas');
    const data = await res.json();
    TOKEN = data.token; USER = data.user;
    try { sessionStorage.setItem('wolfToken', TOKEN); } catch (e) {}
    await bootApp();
  } catch (e) {
    errEl.textContent = e.message || 'Credenciales inválidas.';
    errEl.style.display = 'block';
  }
});

document.getElementById('btnLogout').addEventListener('click', logout);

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

async function bootApp() {
  document.getElementById('loginScreen').style.display = 'none';
  document.getElementById('appShell').style.display = 'flex';
  document.getElementById('userBadge').textContent = `${USER.nombre} · ${USER.rol}`;
  applyRoleUI();
  await refreshAllSelectsAndViews();
}

/* ---------------- Navegación ---------------- */
document.getElementById('tabs').addEventListener('click', (ev) => {
  const btn = ev.target.closest('button[data-tab]');
  if (!btn) return;
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('active', b === btn));
  document.querySelectorAll('.panel').forEach(p => p.classList.toggle('active', p.id === 'panel-' + btn.dataset.tab));
  document.getElementById('appShell').classList.remove('sidebar-open');
  refreshAllSelectsAndViews();
});

/* ---------------- Menú móvil (sidebar como drawer) ---------------- */
document.getElementById('menuToggle').addEventListener('click', () => document.getElementById('appShell').classList.add('sidebar-open'));
document.getElementById('sidebarBackdrop').addEventListener('click', () => document.getElementById('appShell').classList.remove('sidebar-open'));

/* ---------------- Carga de enlaces (cache simple en memoria) ---------------- */
let ENLACES = [];
async function cargarEnlaces() { ENLACES = await api('/enlaces'); }
function fillEnlaceSelect(select, selectedId) {
  if (!select) return;
  select.innerHTML = ENLACES.map(e => `<option value="${e.id}">${e.id} — ${escapeHtml(e.nombre)}</option>`).join('') || '<option value="">(sin enlaces)</option>';
  if (selectedId && ENLACES.some(e => e.id === selectedId)) select.value = selectedId;
}

async function refreshAllSelectsAndViews() {
  await cargarEnlaces();
  const activeTab = document.querySelector('#tabs button.active')?.dataset.tab || 'dashboard';
  ['a_enlaceId', 'a_filtroEnlace', 'c_enlaceId', 'r_enlaceId', 'r_filtroEnlace', 'an_enlaceId', 'rp_enlaceId'].forEach(id => fillEnlaceSelect(document.getElementById(id)));

  if (activeTab === 'dashboard') await renderDashboard();
  if (activeTab === 'inventario') await renderInventario();
  if (activeTab === 'adquisicion') await renderAdquisiciones();
  if (activeTab === 'calculo') { await fillAdqSelect(document.getElementById('c_adqId'), document.getElementById('c_enlaceId').value); await renderCalculo(); }
  if (activeTab === 'rendimiento') await renderRendimiento();
  if (activeTab === 'analisis') await renderAnalisis();
  if (activeTab === 'reporte') await renderReportes();
  if (activeTab === 'alertas') await renderAlertas();
  await refreshAlertDot();
}

async function refreshAlertDot() {
  try {
    const list = await api('/alertas');
    const pendientes = list.some(a => !a.atendida);
    document.getElementById('alertDot').style.display = pendientes ? 'block' : 'none';
  } catch (e) { /* noop */ }
}

async function fillAdqSelect(select, enlaceId) {
  if (!select || !enlaceId) { if (select) select.innerHTML = ''; return; }
  const list = await api(`/adquisiciones?enlaceId=${encodeURIComponent(enlaceId)}`);
  select.innerHTML = list.map(a => `<option value="${a.id}">${fmtDate(a.timestamp)} · Rx ${a.rx_dbm} dBm</option>`).join('') || '<option value="">(sin mediciones)</option>';
}

/* ---------------- Dashboard ---------------- */
async function renderDashboard() {
  const el = document.getElementById('dashboardCards');
  if (ENLACES.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>No hay enlaces registrados.</span></div>`; return; }
  const cards = await Promise.all(ENLACES.map(async (enlace) => {
    const an = await api(`/analisis/${enlace.id}`);
    if (!an.calculo) return `<div class="card"><h3 style="margin-top:0;">${enlace.id}</h3><div class="empty-state">${emptyIcon()}<span>Sin mediciones registradas.</span></div></div>`;
    const { calculo, causa, adq, rend } = an;
    const consumido = calculo.consumidoPct;
    const gaugeLevel = consumido >= UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT ? 'critical' : consumido >= 25 ? 'warning' : 'good';
    const fresh = (Date.now() - new Date(adq.timestamp).getTime()) < 5 * 60 * 1000;
    return `<div class="card">
      <div class="flex-between"><h3 style="margin-top:0;">${enlace.id} — ${escapeHtml(enlace.nombre)}</h3>
        ${statusChip(causa.alerta ? (causa.tipo === 'fisica' ? 'critical' : 'warning') : 'good', causa.alerta ? 'ALERTA' : 'OK')}</div>
      <div class="grid cols-4">
        <div class="kpi"><div class="v">${calculo.margen.toFixed(2)} dB</div><div class="l">Margen óptico</div></div>
        <div class="kpi"><div class="v">${calculo.atenReal.toFixed(2)} dB</div><div class="l">Atenuación real</div></div>
        <div class="kpi"><div class="v">${rend ? rend.crc_errors : '—'}</div><div class="l">Errores CRC</div></div>
        <div class="kpi"><div class="v" style="color:${fresh ? 'var(--success-text)' : 'var(--status-critical)'}">${fmtDate(adq.timestamp)}</div><div class="l">Última medición</div></div>
      </div>
      <div class="gauge-wrap"><div class="gauge-track"><div class="gauge-fill" style="width:${Math.min(100, consumido)}%; background:var(--status-${gaugeLevel});"></div></div>
        <div class="gauge-label"><span>Margen consumido: ${consumido.toFixed(1)}%</span><span>Umbral REQ-04: ${UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT}%</span></div></div>
      <p style="margin:10px 0 0; font-size:12.5px;"><strong>Diagnóstico:</strong> ${escapeHtml(causa.causa)} — ${escapeHtml(causa.detalle)}</p>
    </div>`;
  }));
  el.innerHTML = cards.join('');
}

/* ---------------- Inventario ---------------- */
async function renderInventario() {
  const el = document.getElementById('tablaEnlaces');
  if (ENLACES.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>No hay enlaces.</span></div>`; return; }
  el.innerHTML = `<table><thead><tr><th>ID</th><th>Nombre</th><th>Fibra</th><th>Long.(km)</th><th>Rx Sens.</th><th>Margen base</th><th>Línea base atenuación</th>${canWrite() ? '<th></th>' : ''}</tr></thead><tbody>
    ${ENLACES.map(e => `<tr>
      <td>${e.id}</td><td>${escapeHtml(e.nombre)}</td><td>${escapeHtml(e.tipo_fibra)}</td><td>${e.longitud_km}</td>
      <td>${e.rx_sensibilidad_dbm}</td><td>${e.margen_base_db}</td><td>${e.atenuacion_baseline_db != null ? e.atenuacion_baseline_db + ' dB' : '— (se fija con la 1ª medición)'}</td>
      ${canWrite() ? `<td><button class="btn small" style="background:var(--status-critical);" data-del-enlace="${e.id}">Eliminar</button></td>` : ''}
    </tr>`).join('')}
  </tbody></table>`;
}

document.getElementById('formEnlace').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const data = {
    id: document.getElementById('e_id').value.trim(), nombre: document.getElementById('e_nombre').value.trim(),
    tipo_fibra: document.getElementById('e_tipoFibra').value.trim(), longitud_km: parseFloat(document.getElementById('e_longitud').value),
    wavelength_default_nm: parseInt(document.getElementById('e_wavelength').value, 10), rx_sensibilidad_dbm: parseFloat(document.getElementById('e_rxsens').value),
    margen_base_db: parseFloat(document.getElementById('e_margenbase').value), conector_tipo: document.getElementById('e_conector').value.trim(),
    extremo_a: document.getElementById('e_extremoA').value.trim(), extremo_b: document.getElementById('e_extremoB').value.trim(),
    fecha_instalacion: document.getElementById('e_fecha').value || null
  };
  try { await api('/enlaces', { method: 'POST', body: JSON.stringify(data) }); document.getElementById('formEnlace').reset(); await refreshAllSelectsAndViews(); }
  catch (e) { alert(e.message); }
});
document.getElementById('tablaEnlaces').addEventListener('click', async (ev) => {
  const delBtn = ev.target.closest('[data-del-enlace]');
  if (!delBtn) return;
  if (!confirm('¿Eliminar este enlace y sus mediciones?')) return;
  await api(`/enlaces/${delBtn.dataset.delEnlace}`, { method: 'DELETE' });
  await refreshAllSelectsAndViews();
});

/* ---------------- Adquisición ---------------- */
async function renderAdquisiciones() {
  const filtro = document.getElementById('a_filtroEnlace').value;
  const el = document.getElementById('tablaAdquisiciones');
  if (!filtro) { el.innerHTML = ''; return; }
  const list = await api(`/adquisiciones?enlaceId=${encodeURIComponent(filtro)}`);
  if (list.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>No hay mediciones.</span></div>`; return; }
  el.innerHTML = `<table><thead><tr><th>Fecha</th><th>λ</th><th>Tx</th><th>Rx</th><th>OTDR</th><th>Δ Aten.</th><th>Reflectancia</th><th>Nota</th>${canWrite() ? '<th></th>' : ''}</tr></thead><tbody>
    ${list.map(a => `<tr>
      <td>${fmtDate(a.timestamp)}</td><td>${a.wavelength_nm}</td><td>${a.tx_dbm}</td><td>${a.rx_dbm}</td>
      <td>${a.otdr_event_km != null ? a.otdr_event_km + ' km' : '—'}</td><td>${Number(a.atten_delta_otdr_db).toFixed(2)}</td>
      <td>${a.reflectance_status === 'fuera_norma' ? statusChip('critical', 'Fuera de norma') : statusChip('good', 'Normal')}</td>
      <td style="max-width:200px; white-space:normal;">${escapeHtml(a.nota || '')}</td>
      ${canWrite() ? `<td><button class="btn small" style="background:var(--status-critical);" data-del-adq="${a.id}">Eliminar</button></td>` : ''}
    </tr>`).join('')}
  </tbody></table>`;
}
document.getElementById('a_filtroEnlace').addEventListener('change', renderAdquisiciones);
document.getElementById('tablaAdquisiciones').addEventListener('click', async (ev) => {
  const delBtn = ev.target.closest('[data-del-adq]');
  if (!delBtn) return;
  await api(`/adquisiciones/${delBtn.dataset.delAdq}`, { method: 'DELETE' });
  await renderAdquisiciones();
});
document.getElementById('formAdquisicion').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const body = {
    enlace_id: document.getElementById('a_enlaceId').value, wavelength_nm: parseInt(document.getElementById('a_wavelength').value, 10),
    tx_dbm: parseFloat(document.getElementById('a_tx').value), rx_dbm: parseFloat(document.getElementById('a_rx').value),
    otdr_event_km: document.getElementById('a_otdrkm').value === '' ? null : parseFloat(document.getElementById('a_otdrkm').value),
    atten_delta_otdr_db: parseFloat(document.getElementById('a_delta').value || 0), reflectance_status: document.getElementById('a_reflect').value,
    nota: document.getElementById('a_nota').value.trim()
  };
  try {
    const result = await api('/adquisiciones', { method: 'POST', body: JSON.stringify(body) });
    document.getElementById('formAdquisicion').reset();
    document.getElementById('a_filtroEnlace').value = body.enlace_id;
    if (result.alertas?.length) alert(`Se generaron ${result.alertas.length} alerta(s) automática(s). Revisa la pestaña Alertas.`);
    await renderAdquisiciones();
  } catch (e) { alert(e.message); }
});

const ESCENARIOS = {
  T1: { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.8, otdr_event_km: '', atten_delta_otdr_db: 0, reflectance_status: 'normal', nota: 'Caso T1: enlace nominal.' },
  T2: { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -15.3, otdr_event_km: 5.0, atten_delta_otdr_db: 2.5, reflectance_status: 'normal', nota: 'Caso T2: suciedad en conector.' },
  T3: { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.9, otdr_event_km: 8.12, atten_delta_otdr_db: 0.3, reflectance_status: 'fuera_norma', nota: 'Caso T3: macrocurvatura.' },
  T4: { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.8, otdr_event_km: '', atten_delta_otdr_db: 0, reflectance_status: 'normal', nota: 'Caso T4: saturación por tráfico burst.' }
};
document.querySelectorAll('[data-scenario]').forEach(btn => btn.addEventListener('click', () => {
  const esc = ESCENARIOS[btn.dataset.scenario];
  document.getElementById('a_wavelength').value = esc.wavelength_nm;
  document.getElementById('a_tx').value = esc.tx_dbm;
  document.getElementById('a_rx').value = esc.rx_dbm;
  document.getElementById('a_otdrkm').value = esc.otdr_event_km;
  document.getElementById('a_delta').value = esc.atten_delta_otdr_db;
  document.getElementById('a_reflect').value = esc.reflectance_status;
  document.getElementById('a_nota').value = esc.nota;
}));

/* ---------------- Cálculo Óptico ---------------- */
document.getElementById('c_enlaceId').addEventListener('change', async () => { await fillAdqSelect(document.getElementById('c_adqId'), document.getElementById('c_enlaceId').value); await renderCalculo(); });
document.getElementById('c_adqId').addEventListener('change', renderCalculo);
async function renderCalculo() {
  const enlaceId = document.getElementById('c_enlaceId').value;
  const adqId = document.getElementById('c_adqId').value;
  const el = document.getElementById('calculoResultado');
  if (!enlaceId || !adqId) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>Selecciona un enlace con mediciones.</span></div>`; return; }
  const an = await api(`/analisis/${enlaceId}`);
  const enlace = ENLACES.find(e => e.id === enlaceId);
  const c = an.calculo;
  if (!c) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>Sin mediciones.</span></div>`; return; }
  const nivelMargen = c.consumidoPct >= UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT ? 'critical' : c.consumidoPct >= 25 ? 'warning' : 'good';
  el.innerHTML = `<div class="card">
    <h3 style="margin-top:0;">Presupuesto óptico — ${enlaceId}</h3>
    <div class="grid cols-4">
      <div class="kpi"><div class="v">${c.atenNom.toFixed(2)} dB</div><div class="l">Atenuación nominal (fibra)</div></div>
      <div class="kpi"><div class="v">${c.atenReal.toFixed(2)} dB</div><div class="l">Atenuación real</div></div>
      <div class="kpi"><div class="v">${c.presupuesto.toFixed(2)} dB</div><div class="l">Presupuesto óptico</div></div>
      <div class="kpi"><div class="v">${c.margen.toFixed(2)} dB</div><div class="l">Margen medido</div></div>
    </div>
    <div class="gauge-wrap"><div class="gauge-track"><div class="gauge-fill" style="width:${Math.min(100, c.consumidoPct)}%; background:var(--status-${nivelMargen});"></div></div>
      <div class="gauge-label"><span>Margen consumido (base ${enlace.margen_base_db} dB): ${c.consumidoPct.toFixed(1)}%</span></div></div>
    <h3>Cumplimiento normativo (REQ-03 — drift vs. línea base de instalación)</h3>
    <p>${c.cumple ? statusChip('good', 'Cumple') + ' Sin drift significativo respecto a la línea base (' + (enlace.atenuacion_baseline_db ?? '—') + ' dB) + ' + TOLERANCIA_INSTALACION_DB + ' dB de tolerancia.' : statusChip('critical', 'No cumple') + ' Atenuación real excede la línea base + tolerancia — inspección física recomendada.'}</p>
  </div>`;
}

/* ---------------- Rendimiento ---------------- */
function svgBarChart(records) {
  if (records.length === 0) return `<div class="empty-state">${emptyIcon()}<span>No hay registros.</span></div>`;
  const data = records.slice(0, 12).reverse();
  const w = 760, h = 190, padL = 36, padB = 26, padT = 10, padR = 10;
  const chartW = w - padL - padR, chartH = h - padT - padB;
  const barGap = 10, barW = Math.max(14, chartW / data.length - barGap), maxVal = 100;
  const gridlines = [0, 25, 50, 75, 100].map(v => { const y = padT + chartH - (v / maxVal) * chartH;
    return `<line class="gridline" x1="${padL}" x2="${w - padR}" y1="${y}" y2="${y}"></line><text x="${padL - 6}" y="${y + 3}" text-anchor="end">${v}</text>`; }).join('');
  const bars = data.map((r, i) => {
    const x = padL + i * (barW + barGap), val = Math.min(100, r.utilizacion_pct), bh = (val / maxVal) * chartH, y = padT + chartH - bh;
    const level = r.crc_errors > 0 ? 'critical' : val >= UMBRAL_UTILIZACION_SATURACION_PCT ? 'warning' : 'good';
    const label = new Date(r.timestamp).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit' });
    return `<g><rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="4" fill="var(--status-${level})"><title>${fmtDate(r.timestamp)} · ${r.utilizacion_pct}% · CRC ${r.crc_errors}</title></rect>
      <text class="bar-label" x="${x + barW / 2}" y="${y - 5}" text-anchor="middle">${r.utilizacion_pct}%</text>
      <text x="${x + barW / 2}" y="${h - 6}" text-anchor="middle">${label}</text></g>`;
  }).join('');
  return `<svg class="svg-chart" viewBox="0 0 ${w} ${h}" style="width:100%; max-width:${w}px; height:auto;">${gridlines}<line class="baseline" x1="${padL}" x2="${w - padR}" y1="${padT + chartH}" y2="${padT + chartH}"></line>${bars}</svg>
    <div class="row-actions" style="margin-top:4px;">${statusChip('good', 'OK')} ${statusChip('warning', 'Saturación')} ${statusChip('critical', 'Errores CRC')}</div>`;
}
async function renderRendimiento() {
  const filtro = document.getElementById('r_filtroEnlace').value;
  if (!filtro) { document.getElementById('chartRendimiento').innerHTML = ''; document.getElementById('tablaRendimiento').innerHTML = ''; return; }
  const list = await api(`/rendimientos?enlaceId=${encodeURIComponent(filtro)}`);
  document.getElementById('chartRendimiento').innerHTML = svgBarChart(list);
  const el = document.getElementById('tablaRendimiento');
  if (list.length === 0) { el.innerHTML = ''; return; }
  el.innerHTML = `<table><thead><tr><th>Fecha</th><th>Throughput</th><th>Utilización</th><th>Latencia</th><th>CRC</th>${canWrite() ? '<th></th>' : ''}</tr></thead><tbody>
    ${list.map(r => `<tr><td>${fmtDate(r.timestamp)}</td><td>${r.throughput_mbps}</td><td>${r.utilizacion_pct}</td><td>${r.latencia_ms}</td>
      <td>${r.crc_errors > 0 ? statusChip('critical', r.crc_errors) : r.crc_errors}</td>
      ${canWrite() ? `<td><button class="btn small" style="background:var(--status-critical);" data-del-rend="${r.id}">Eliminar</button></td>` : ''}</tr>`).join('')}
  </tbody></table>`;
}
document.getElementById('r_filtroEnlace').addEventListener('change', renderRendimiento);
document.getElementById('tablaRendimiento').addEventListener('click', async (ev) => {
  const delBtn = ev.target.closest('[data-del-rend]');
  if (!delBtn) return;
  await api(`/rendimientos/${delBtn.dataset.delRend}`, { method: 'DELETE' });
  await renderRendimiento();
});
document.getElementById('formRendimiento').addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const body = {
    enlace_id: document.getElementById('r_enlaceId').value, throughput_mbps: parseFloat(document.getElementById('r_throughput').value),
    utilizacion_pct: parseFloat(document.getElementById('r_utilizacion').value), latencia_ms: parseFloat(document.getElementById('r_latencia').value),
    crc_errors: parseInt(document.getElementById('r_crc').value, 10)
  };
  try {
    await api('/rendimientos', { method: 'POST', body: JSON.stringify(body) });
    document.getElementById('formRendimiento').reset(); document.getElementById('r_crc').value = 0;
    document.getElementById('r_filtroEnlace').value = body.enlace_id;
    await renderRendimiento();
  } catch (e) { alert(e.message); }
});

/* ---------------- Análisis ---------------- */
document.getElementById('an_enlaceId').addEventListener('change', renderAnalisis);
document.getElementById('btnRefrescarAnalisis').addEventListener('click', renderAnalisis);
async function renderAnalisis() {
  const enlaceId = document.getElementById('an_enlaceId').value;
  const el = document.getElementById('analisisResultado');
  if (!enlaceId) { el.innerHTML = ''; return; }
  const an = await api(`/analisis/${enlaceId}`);
  if (!an.calculo) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>Sin mediciones para este enlace.</span></div>`; return; }
  const { calculo: c, causa } = an;
  const alertaMargen = c.consumidoPct >= UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT;
  el.innerHTML = `<div class="card">
    <span class="badge-big ${causa.tipo}">${causa.tipo === 'fisica' ? '⚠ CAUSA FÍSICA' : causa.tipo === 'logica' ? '◉ CAUSA LÓGICA' : '✓ NOMINAL'}</span>
    <h3>${escapeHtml(causa.causa)}</h3><p>${escapeHtml(causa.detalle)}</p>
    <p><strong>Margen óptico actual:</strong> ${c.margen.toFixed(2)} dB · <strong>Margen consumido:</strong> ${c.consumidoPct.toFixed(1)}%
      ${alertaMargen ? statusChip('critical', 'Alerta REQ-04') : statusChip('good', 'Dentro de umbral')}</p>
    <h3>Recomendación</h3><p>${escapeHtml(causa.recomendacion)}</p>
  </div>`;
}
document.getElementById('btnValidarCasos').addEventListener('click', async () => {
  const enlaceId = document.getElementById('an_enlaceId').value;
  if (!enlaceId) return;
  const resultados = await api(`/analisis/${enlaceId}/validar-casos`);
  document.getElementById('validacionResultado').innerHTML = `<table><thead><tr><th>Caso</th><th>Resultado esperado (informe)</th><th>Causa (motor)</th><th>Estado</th></tr></thead><tbody>
    ${resultados.map(r => `<tr><td>${r.caso}</td><td>${escapeHtml(r.esperado)}</td><td>${escapeHtml(r.causa.causa)}</td>
      <td>${r.cumple ? statusChip('good', 'Cumple') : statusChip('critical', 'No cumple')}</td></tr>`).join('')}
  </tbody></table>`;
});

/* ---------------- Reporte ---------------- */
document.getElementById('btnGenerarReporte').addEventListener('click', async () => {
  const enlaceId = document.getElementById('rp_enlaceId').value;
  if (!enlaceId) { alert('Selecciona un enlace.'); return; }
  try {
    const rep = await api('/reportes', { method: 'POST', body: JSON.stringify({ enlaceId }) });
    document.getElementById('reporteTexto').textContent = rep.texto;
    document.getElementById('reporteTexto').dataset.reporteId = rep.id;
    document.getElementById('reporteSalida').style.display = 'block';
    await renderReportes();
  } catch (e) { alert(e.message); }
});
document.getElementById('btnDescargarPdf').addEventListener('click', async () => {
  const id = document.getElementById('reporteTexto').dataset.reporteId;
  if (!id) return;
  const res = await api(`/reportes/${id}/pdf`);
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url; a.download = `reporte-wolf-${id}.pdf`;
  document.body.appendChild(a); a.click(); a.remove();
  URL.revokeObjectURL(url);
});
async function renderReportes() {
  const list = await api('/reportes');
  const el = document.getElementById('tablaReportes');
  if (list.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>Sin reportes generados.</span></div>`; return; }
  el.innerHTML = `<table><thead><tr><th>Fecha</th><th>Enlace</th><th>Causa</th><th></th></tr></thead><tbody>
    ${list.map(r => `<tr><td>${fmtDate(r.timestamp)}</td><td>${r.enlace_id}</td><td>${escapeHtml(r.causa)}</td>
      <td><button class="btn small secondary" data-view-reporte="${r.id}">Ver</button></td></tr>`).join('')}
  </tbody></table>`;
}
document.getElementById('tablaReportes').addEventListener('click', async (ev) => {
  const viewBtn = ev.target.closest('[data-view-reporte]');
  if (!viewBtn) return;
  const rep = await api(`/reportes/${viewBtn.dataset.viewReporte}`);
  document.getElementById('reporteTexto').textContent = rep.texto;
  document.getElementById('reporteTexto').dataset.reporteId = rep.id;
  document.getElementById('reporteSalida').style.display = 'block';
  document.getElementById('reporteSalida').scrollIntoView({ behavior: 'smooth' });
});

/* ---------------- Alertas ---------------- */
async function renderAlertas() {
  const list = await api('/alertas');
  const el = document.getElementById('tablaAlertas');
  if (list.length === 0) { el.innerHTML = `<div class="empty-state">${emptyIcon()}<span>Sin alertas registradas.</span></div>`; return; }
  el.innerHTML = `<table><thead><tr><th>Fecha</th><th>Enlace</th><th>Tipo</th><th>Mensaje</th><th>Nivel</th><th>Estado</th>${canWrite() ? '<th></th>' : ''}</tr></thead><tbody>
    ${list.map(a => `<tr><td>${fmtDate(a.timestamp)}</td><td>${a.enlace_id}</td><td>${a.tipo}</td><td>${escapeHtml(a.mensaje)}</td>
      <td>${statusChip(a.nivel === 'critical' ? 'critical' : 'warning', a.nivel)}</td>
      <td>${a.atendida ? statusChip('good', 'Atendida') : statusChip('warning', 'Pendiente')}</td>
      ${canWrite() ? `<td>${a.atendida ? '' : `<button class="btn small secondary" data-atender="${a.id}">Marcar atendida</button>`}</td>` : ''}</tr>`).join('')}
  </tbody></table>`;
}
document.getElementById('tablaAlertas').addEventListener('click', async (ev) => {
  const btn = ev.target.closest('[data-atender]');
  if (!btn) return;
  await api(`/alertas/${btn.dataset.atender}/atender`, { method: 'PATCH' });
  await renderAlertas();
});

/* ---------------- Inicialización ---------------- */
(async function init() {
  const saved = (() => { try { return sessionStorage.getItem('wolfToken'); } catch (e) { return null; } })();
  if (saved) {
    TOKEN = saved;
    try {
      // valida el token reutilizando un endpoint protegido liviano
      await api('/enlaces');
      // decodificar el rol/nombre desde el JWT (payload base64, solo lectura en cliente)
      const payload = JSON.parse(atob(saved.split('.')[1]));
      USER = { nombre: payload.nombre, rol: payload.rol, email: payload.email };
      await bootApp();
      return;
    } catch (e) { logout(); }
  }
})();
setInterval(() => {
  const activeTab = document.querySelector('nav.tabs button.active')?.dataset.tab;
  if (activeTab === 'dashboard' && USER) renderDashboard();
}, 20000);
