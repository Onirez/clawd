import pg from 'pg';
import { config } from '../config.js';

// Neon fournit les paramètres TLS dans la chaîne de connexion.
export const pool = new pg.Pool({
  connectionString: config.databaseUrl,
  max: 5,
  idleTimeoutMillis: 30_000,
  connectionTimeoutMillis: 10_000,
});
pool.on('error', (e) => console.error('Postgres :', e.message));

// Une modification de mémoire, une suppression et une réingestion du même
// serveur sont ordonnées, même si deux processus se chevauchent au déploiement.
export async function guildWrite<T>(guildId: string, work: (db: pg.PoolClient) => Promise<T>): Promise<T> {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock(hashtextextended($1, 0))', [guildId]);
    const result = await work(db);
    await db.query('COMMIT');
    return result;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}
