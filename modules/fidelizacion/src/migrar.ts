import { readdir, readFile } from 'node:fs/promises';
import { poolPropietario as pool } from './db.js';

export async function migrar(): Promise<void> {
  await pool.query('CREATE TABLE IF NOT EXISTS migraciones (nombre text PRIMARY KEY, en timestamptz NOT NULL DEFAULT now())');
  const carpeta = new URL('../migrations/', import.meta.url);
  for (const nombre of (await readdir(carpeta)).sort()) {
    const { rowCount } = await pool.query('SELECT 1 FROM migraciones WHERE nombre = $1', [nombre]);
    if (rowCount) continue;
    const sql = await readFile(new URL(nombre, carpeta), 'utf8');
    const tx = await pool.connect();
    try {
      await tx.query('BEGIN');
      await tx.query(sql);
      await tx.query('INSERT INTO migraciones (nombre) VALUES ($1)', [nombre]);
      await tx.query('COMMIT');
    } catch (error) {
      await tx.query('ROLLBACK');
      throw error;
    } finally {
      tx.release();
    }
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  await migrar();
  await pool.end();
}
