import { comoNegocio, pool } from '../db.js';
import { avisarApple } from './apple.js';
import { actualizarClaseGoogle, avisarGoogle } from './google.js';

/**
 * El local cambió su tarjeta: se le avisa a cada teléfono que la tenga guardada, en silencio.
 * Se marca antes de empezar; si el local la vuelve a cambiar mientras tanto, el próximo latido reparte de nuevo.
 */
export async function repartirDiseno(negocioId: string): Promise<number> {
  return comoNegocio(negocioId, async () => {
    const { rows } = await pool.query(
      `UPDATE negocios SET tarjeta_repartida_en = now()
       WHERE id = $1 AND tarjeta_disenada_en IS NOT NULL AND (tarjeta_repartida_en IS NULL OR tarjeta_repartida_en < tarjeta_disenada_en)
       RETURNING id`, [negocioId]);
    if (!rows[0]) return 0;
    const { rows: clientes } = await pool.query<{ id: string }>('SELECT id FROM clientes WHERE negocio_id = $1 AND acepto_datos_en IS NOT NULL', [negocioId]);
    // La clase de Google es una por local: basta actualizarla una vez.
    let clase = false;
    for (const { id } of clientes) {
      if (!clase) clase = await actualizarClaseGoogle(id).then(() => true, () => false);
      await Promise.allSettled([avisarApple(id), avisarGoogle(id)]);
    }
    return clientes.length;
  });
}
