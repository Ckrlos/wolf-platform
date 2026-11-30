const { calcularOptico, clasificarCausa, UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT } = require('./engine');

// atenuacion_baseline_db = 9.8 dB: la atenuación real medida en la caracterización inicial
// del enlace (Tx -3.0 dBm, Rx -12.8 dBm). El cumplimiento normativo se mide como drift
// respecto a esta línea base, no contra la atenuación teórica de fibra desnuda.
const enlace = { longitud_km: 12.45, rx_sensibilidad_dbm: -20.0, margen_base_db: 7.2, atenuacion_baseline_db: 9.8 };

describe('calcularOptico', () => {
  test('caso base T1: margen 7.2 dB, cumple norma (sin drift respecto a la línea base)', () => {
    const c = calcularOptico(enlace, { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.8 });
    expect(c.margen).toBeCloseTo(7.2, 1);
    expect(c.cumple).toBe(true);
    expect(c.consumidoPct).toBeCloseTo(0, 1);
  });

  test('caso T2: pérdida adicional por suciedad reduce el margen y consume > 0%', () => {
    const c = calcularOptico(enlace, { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -15.3 });
    expect(c.margen).toBeCloseTo(4.7, 1);
    expect(c.consumidoPct).toBeGreaterThan(0);
  });

  test('sin línea base definida, el cumplimiento normativo no puede evaluar drift y pasa por defecto', () => {
    const enlaceSinBaseline = { ...enlace, atenuacion_baseline_db: null };
    const c = calcularOptico(enlaceSinBaseline, { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.8 });
    expect(c.cumple).toBe(true);
  });

  test('una atenuación real muy por encima de la línea base + tolerancia no cumple', () => {
    const c = calcularOptico(enlace, { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -20.0 });
    expect(c.atenReal).toBeCloseTo(17.0, 1);
    expect(c.cumple).toBe(false);
  });

  test('atenuación nominal usa el coeficiente ITU-T G.652.D correcto por longitud de onda', () => {
    const c1310 = calcularOptico(enlace, { wavelength_nm: 1310, tx_dbm: -3.0, rx_dbm: -12.8 });
    const c1550 = calcularOptico(enlace, { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -12.8 });
    expect(c1310.atenNom).toBeCloseTo(12.45 * 0.35, 3);
    expect(c1550.atenNom).toBeCloseTo(12.45 * 0.21, 3);
  });
});

describe('clasificarCausa — casos documentados T1-T4 (Sección 4.3 del informe)', () => {
  test('T1: enlace nominal dentro de presupuesto', () => {
    const r = clasificarCausa({ attenDeltaOtdrDb: 0, reflectanceStatus: 'normal', otdrEventKm: null, crcErrors: 0, utilizacionPct: 45 });
    expect(r.tipo).toBe('nominal');
    expect(r.alerta).toBe(false);
  });

  test('T2: pérdida adicional por suciedad genera alerta física', () => {
    const r = clasificarCausa({ attenDeltaOtdrDb: 2.5, reflectanceStatus: 'normal', otdrEventKm: 5.0, crcErrors: 0, utilizacionPct: 46 });
    expect(r.tipo).toBe('fisica');
    expect(r.causa).toMatch(/suciedad/i);
    expect(r.alerta).toBe(true);
  });

  test('T3: reflectancia fuera de norma localiza macrocurvatura a 8.12 km', () => {
    const r = clasificarCausa({ attenDeltaOtdrDb: 0.3, reflectanceStatus: 'fuera_norma', otdrEventKm: 8.12, crcErrors: 0, utilizacionPct: 47 });
    expect(r.tipo).toBe('fisica');
    expect(r.detalle).toMatch(/8.12 km/);
  });

  test('T4: saturación de interfaz por tráfico burst se clasifica como causa lógica', () => {
    const r = clasificarCausa({ attenDeltaOtdrDb: 0, reflectanceStatus: 'normal', otdrEventKm: null, crcErrors: 0, utilizacionPct: 92 });
    expect(r.tipo).toBe('logica');
    expect(r.causa).toMatch(/saturación/i);
    expect(r.alerta).toBe(false);
  });

  test('reflectancia fuera de norma tiene prioridad sobre un delta de atenuación por suciedad', () => {
    const r = clasificarCausa({ attenDeltaOtdrDb: 2.5, reflectanceStatus: 'fuera_norma', otdrEventKm: 3.0, crcErrors: 0, utilizacionPct: 50 });
    expect(r.causa).toMatch(/macrocurvatura/i);
  });

  test('errores CRC sin evento físico se clasifican como causa lógica de transporte', () => {
    const r = clasificarCausa({ attenDeltaOtdrDb: 0, reflectanceStatus: 'normal', otdrEventKm: null, crcErrors: 12, utilizacionPct: 40 });
    expect(r.tipo).toBe('logica');
    expect(r.alerta).toBe(true);
  });
});

describe('umbral de alerta preventiva REQ-04', () => {
  test('margen consumido >= 50% debe considerarse alerta preventiva', () => {
    const c = calcularOptico(enlace, { wavelength_nm: 1550, tx_dbm: -3.0, rx_dbm: -18.0 });
    expect(c.consumidoPct).toBeGreaterThanOrEqual(UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT);
  });
});
