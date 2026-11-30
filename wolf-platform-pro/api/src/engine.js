// Motor de cálculo óptico y correlación de causa raíz (Módulos 3 y 5 del informe WOLF).
// Funciones puras: sin I/O, sin dependencias de Express/DB, para poder testear con Jest.

const ATEN_COEF_DB_KM = { 1310: 0.35, 1550: 0.21 };
const UMBRAL_ATEN_SUCIEDAD_DB = 1.0;
const UMBRAL_UTILIZACION_SATURACION_PCT = 85;
const UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT = 50; // REQ-04
const TOLERANCIA_INSTALACION_DB = 3.0; // REQ-03

function atenuacionNominalDb(longitudKm, wavelengthNm) {
  const coef = ATEN_COEF_DB_KM[wavelengthNm] ?? ATEN_COEF_DB_KM[1550];
  return longitudKm * coef;
}
function margenOpticoDb(rxDbm, rxSensibilidadDbm) { return rxDbm - rxSensibilidadDbm; }
function presupuestoOpticoDb(txDbm, rxSensibilidadDbm) { return txDbm - rxSensibilidadDbm; }
function margenConsumidoPct(margenBaseDb, margenActualDb) {
  const consumido = margenBaseDb - margenActualDb;
  return Math.max(0, (consumido / margenBaseDb) * 100);
}
// La atenuación real de un enlace instalado (conectores + empalmes + margen de diseño)
// es siempre mayor que la atenuación teórica de fibra desnuda (atenNom) — por eso el
// cumplimiento normativo (REQ-03) no se mide contra atenNom, sino contra la línea base
// de instalación del enlace (primera medición de referencia, "atenuacion_baseline_db"):
// se evalúa si hay DRIFT (degradación) respecto a cómo se comisionó el enlace, que es
// la misma lógica de comparación de trazas OTDR contra una traza de referencia.
function cumpleNormaAtenuacion(atenReal, atenuacionBaselineDb) {
  if (atenuacionBaselineDb == null) return true; // sin línea base aún: no hay drift que evaluar
  return atenReal <= atenuacionBaselineDb + TOLERANCIA_INSTALACION_DB;
}

function calcularOptico(enlace, adq) {
  const atenNom = atenuacionNominalDb(enlace.longitud_km, adq.wavelength_nm);
  const atenReal = adq.tx_dbm - adq.rx_dbm;
  const margen = margenOpticoDb(adq.rx_dbm, enlace.rx_sensibilidad_dbm);
  const presupuesto = presupuestoOpticoDb(adq.tx_dbm, enlace.rx_sensibilidad_dbm);
  const consumidoPct = margenConsumidoPct(enlace.margen_base_db, margen);
  const cumple = cumpleNormaAtenuacion(atenReal, enlace.atenuacion_baseline_db);
  return { atenNom, atenReal, margen, presupuesto, consumidoPct, cumple };
}

function clasificarCausa({ attenDeltaOtdrDb = 0, reflectanceStatus = 'normal', otdrEventKm = null, crcErrors = 0, utilizacionPct = 0 }) {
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

module.exports = {
  ATEN_COEF_DB_KM, UMBRAL_ATEN_SUCIEDAD_DB, UMBRAL_UTILIZACION_SATURACION_PCT,
  UMBRAL_MARGEN_CONSUMIDO_ALERTA_PCT, TOLERANCIA_INSTALACION_DB,
  atenuacionNominalDb, margenOpticoDb, presupuestoOpticoDb, margenConsumidoPct,
  cumpleNormaAtenuacion, calcularOptico, clasificarCausa
};
