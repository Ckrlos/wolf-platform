const { Pool } = require('pg');

const pool = new Pool({
  host: process.env.PGHOST || 'db',
  port: parseInt(process.env.PGPORT || '5432', 10),
  user: process.env.PGUSER || 'wolf',
  password: process.env.PGPASSWORD || 'wolf',
  database: process.env.PGDATABASE || 'wolf',
});

module.exports = { pool };
