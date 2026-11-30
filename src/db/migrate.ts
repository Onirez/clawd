import { pool } from './pool.js';
import { SCHEMA_SQL } from './schema.js';

try {
  console.log('🗄️  Migration...');
  await pool.query(SCHEMA_SQL);
  console.log('✅ Migration terminée');
  await pool.end();
} catch (e) {
  console.error('❌ Migration échouée:', e);
  process.exit(1);
}
