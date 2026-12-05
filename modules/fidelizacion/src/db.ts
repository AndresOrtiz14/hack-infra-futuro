import { AsyncLocalStorage } from 'node:async_hooks';
import pg from 'pg';

/** Conexión con todos los permisos. Solo para migraciones, scripts y pruebas. */
export const poolPropietario = new pg.Pool({ connectionString: process.env.DATABASE_URL });

export type Tx = pg.PoolClient;

type Contexto = { tipo: 'sistema' } | { tipo: 'negocio'; negocioId: string };

const contexto = new AsyncLocalStorage<Contexto>();

/** Para lo que aún no sabe de qué negocio es: buscar una llave, un slug o un token. */
export const comoSistema = <T>(fn: () => T): T => contexto.run({ tipo: 'sistema' }, fn);

/** Todo lo que corra dentro solo puede ver y tocar las filas de ese negocio. */
export const comoNegocio = <T>(negocioId: string, fn: () => T): T => contexto.run({ tipo: 'negocio', negocioId }, fn);

function contextoActual(): Contexto {
  const actual = contexto.getStore();
  if (!actual) throw new Error('Consulta sin negocio: usa comoNegocio o comoSistema');
  return actual;
}

export async function enTransaccion<T>(fn: (tx: Tx) => Promise<T>): Promise<T> {
  const actual = contextoActual();
  const tx = await poolPropietario.connect();
  try {
    await tx.query('BEGIN');
    if (actual.tipo === 'negocio') {
      // LOCAL: al terminar la transacción la conexión vuelve limpia al pool.
      await tx.query('SET LOCAL ROLE fidelizacion_negocio');
      await tx.query(`SELECT set_config('app.negocio_id', $1, true)`, [actual.negocioId]);
    }
    const resultado = await fn(tx);
    await tx.query('COMMIT');
    return resultado;
  } catch (error) {
    await tx.query('ROLLBACK');
    throw error;
  } finally {
    tx.release();
  }
}

export const pool = {
  query<R extends pg.QueryResultRow = any>(texto: string, valores?: unknown[]): Promise<pg.QueryResult<R>> {
    if (contextoActual().tipo === 'sistema') return poolPropietario.query<R>(texto, valores as any[]);
    return enTransaccion((tx) => tx.query<R>(texto, valores as any[]));
  },
  end: () => poolPropietario.end(),
};
