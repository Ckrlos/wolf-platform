CREATE TABLE IF NOT EXISTS usuarios (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre TEXT NOT NULL,
  email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL,
  rol TEXT NOT NULL CHECK (rol IN ('admin', 'tecnico', 'viewer')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS enlaces (
  id TEXT PRIMARY KEY,
  nombre TEXT NOT NULL,
  tipo_fibra TEXT NOT NULL,
  longitud_km DOUBLE PRECISION NOT NULL,
  wavelength_default_nm INTEGER NOT NULL,
  rx_sensibilidad_dbm DOUBLE PRECISION NOT NULL,
  margen_base_db DOUBLE PRECISION NOT NULL,
  atenuacion_baseline_db DOUBLE PRECISION,
  conector_tipo TEXT,
  extremo_a TEXT,
  extremo_b TEXT,
  fecha_instalacion DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS adquisiciones (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enlace_id TEXT NOT NULL REFERENCES enlaces(id) ON DELETE CASCADE,
  "timestamp" TIMESTAMPTZ NOT NULL DEFAULT now(),
  wavelength_nm INTEGER NOT NULL,
  tx_dbm DOUBLE PRECISION NOT NULL,
  rx_dbm DOUBLE PRECISION NOT NULL,
  otdr_event_km DOUBLE PRECISION,
  atten_delta_otdr_db DOUBLE PRECISION NOT NULL DEFAULT 0,
  reflectance_status TEXT NOT NULL DEFAULT 'normal' CHECK (reflectance_status IN ('normal', 'fuera_norma')),
  nota TEXT,
  created_by UUID REFERENCES usuarios(id)
);

CREATE TABLE IF NOT EXISTS rendimientos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enlace_id TEXT NOT NULL REFERENCES enlaces(id) ON DELETE CASCADE,
  "timestamp" TIMESTAMPTZ NOT NULL DEFAULT now(),
  throughput_mbps DOUBLE PRECISION NOT NULL,
  utilizacion_pct DOUBLE PRECISION NOT NULL,
  latencia_ms DOUBLE PRECISION NOT NULL,
  crc_errors INTEGER NOT NULL DEFAULT 0,
  created_by UUID REFERENCES usuarios(id)
);

CREATE TABLE IF NOT EXISTS reportes (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enlace_id TEXT NOT NULL REFERENCES enlaces(id) ON DELETE CASCADE,
  "timestamp" TIMESTAMPTZ NOT NULL DEFAULT now(),
  causa TEXT NOT NULL,
  texto TEXT NOT NULL,
  created_by UUID REFERENCES usuarios(id)
);

CREATE TABLE IF NOT EXISTS alertas (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  enlace_id TEXT NOT NULL REFERENCES enlaces(id) ON DELETE CASCADE,
  "timestamp" TIMESTAMPTZ NOT NULL DEFAULT now(),
  tipo TEXT NOT NULL,
  mensaje TEXT NOT NULL,
  nivel TEXT NOT NULL CHECK (nivel IN ('warning', 'critical')),
  atendida BOOLEAN NOT NULL DEFAULT false
);

CREATE INDEX IF NOT EXISTS idx_adquisiciones_enlace ON adquisiciones(enlace_id, "timestamp" DESC);
CREATE INDEX IF NOT EXISTS idx_rendimientos_enlace ON rendimientos(enlace_id, "timestamp" DESC);
CREATE INDEX IF NOT EXISTS idx_alertas_enlace ON alertas(enlace_id, "timestamp" DESC);

-- Enlace base del informe (Sección 2.1). atenuacion_baseline_db = Tx(-3.0) - Rx(-12.8) = 9.8 dB,
-- la atenuación real medida en la primera caracterización del enlace (incluye conectores/empalmes).
INSERT INTO enlaces (id, nombre, tipo_fibra, longitud_km, wavelength_default_nm, rx_sensibilidad_dbm, margen_base_db, atenuacion_baseline_db, conector_tipo, extremo_a, extremo_b, fecha_instalacion)
VALUES ('LNK-WOLF-01-SGO', 'Enlace Principal Corporativo', 'Monomodo (SMF) G.652.D', 12.45, 1550, -20.0, 7.2, 9.8, 'LC/UPC', 'Sala CoI, Las Bellotas 199, Providencia', 'Nudo de Distribución', '2026-01-15')
ON CONFLICT (id) DO NOTHING;

-- Los usuarios demo se siembran en el arranque de la API (src/seed.js),
-- generando el hash bcrypt en tiempo de ejecución en vez de hardcodearlo aquí.
