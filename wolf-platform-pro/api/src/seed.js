const bcrypt = require('bcryptjs');
const { pool } = require('./db');

// Usuarios de demostración, configurables por variables de entorno (ver .env.example).
// Si una variable no está definida, se usa el valor por defecto de la demo del curso.
// Cámbialos (o elimina este seed) antes de cualquier uso fuera de la evaluación del proyecto.
const DEMO_USERS = [
  {
    nombre: process.env.ADMIN_NOMBRE || 'Administrador',
    email: process.env.ADMIN_EMAIL || 'admin@wolf.local',
    password: process.env.ADMIN_PASSWORD || 'admin123',
    rol: 'admin',
  },
  {
    nombre: process.env.TECNICO_NOMBRE || 'Técnico de Terreno',
    email: process.env.TECNICO_EMAIL || 'tecnico@wolf.local',
    password: process.env.TECNICO_PASSWORD || 'tecnico123',
    rol: 'tecnico',
  },
  {
    nombre: process.env.VIEWER_NOMBRE || 'Viewer',
    email: process.env.VIEWER_EMAIL || 'viewer@wolf.local',
    password: process.env.VIEWER_PASSWORD || 'viewer123',
    rol: 'viewer',
  },
];

async function seedUsuarios() {
  const { rows } = await pool.query('SELECT count(*)::int AS n FROM usuarios');
  if (rows[0].n > 0) return;
  for (const u of DEMO_USERS) {
    const hash = await bcrypt.hash(u.password, 10);
    await pool.query(
      'INSERT INTO usuarios (nombre, email, password_hash, rol) VALUES ($1, $2, $3, $4) ON CONFLICT (email) DO NOTHING',
      [u.nombre, u.email, hash, u.rol]
    );
  }
  console.log('[seed] usuarios creados:', DEMO_USERS.map(u => `${u.email} (${u.rol})`).join(', '));
}

module.exports = { seedUsuarios, DEMO_USERS };
