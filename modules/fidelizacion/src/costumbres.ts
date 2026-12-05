import { pool } from './db.js';

/**
 * Recalcula las costumbres de todos los clientes del negocio activo con las
 * compras de los últimos 90 días. La hora habitual sale de la mediana de la
 * hora local de compra, y solo se fija con 3 días distintos o más.
 */
export async function calcularCostumbres(ahora: Date = new Date()): Promise<number> {
  const { rowCount } = await pool.query(
    `WITH n AS (SELECT * FROM negocios WHERE id = negocio_activo()),
     compras_90 AS (
       SELECT v.cliente_id, v.fecha, (v.fecha AT TIME ZONE n.zona_horaria) AS local
       FROM compras v, n
       WHERE v.negocio_id = n.id AND v.cliente_id IS NOT NULL AND NOT v.anulada
         AND v.fecha > $1::timestamptz - interval '90 days' AND v.fecha <= $1::timestamptz
     ),
     resumen AS (
       SELECT c.id AS cliente_id,
         COUNT(x.fecha) FILTER (WHERE x.fecha > $1::timestamptz - make_interval(days => n.fiel_dias)) AS visitas_periodo,
         COUNT(DISTINCT x.local::date) FILTER (WHERE x.fecha > $1::timestamptz - make_interval(days => n.fiel_dias)) AS dias_periodo,
         COUNT(DISTINCT x.local::date) AS dias_distintos,
         MAX(x.fecha) AS ultima_visita,
         MIN(x.fecha) AS primera_visita,
         percentile_disc(0.5) WITHIN GROUP (ORDER BY extract(hour FROM x.local) * 60 + extract(minute FROM x.local)) AS mediana,
         n.fiel_visitas
       FROM clientes c CROSS JOIN n
       LEFT JOIN compras_90 x ON x.cliente_id = c.id
       WHERE c.negocio_id = n.id AND c.acepto_datos_en IS NOT NULL
       GROUP BY c.id, n.fiel_visitas
     ),
     favoritos AS (
       SELECT DISTINCT ON (v.cliente_id) v.cliente_id, i.nombre
       FROM compras v JOIN compra_items i ON i.compra_id = v.id
       WHERE v.negocio_id = negocio_activo() AND v.cliente_id IS NOT NULL AND NOT v.anulada AND i.total > 0
         AND v.fecha > $1::timestamptz - interval '90 days' AND v.fecha <= $1::timestamptz
       GROUP BY v.cliente_id, i.nombre
       ORDER BY v.cliente_id, COUNT(*) DESC, SUM(i.total) DESC
     ),
     calculo AS (
       SELECT r.*, f.nombre AS favorito,
         CASE WHEN r.dias_distintos > 1
           THEN extract(epoch FROM r.ultima_visita - r.primera_visita) / 86400 / (r.dias_distintos - 1) END AS frecuencia
       FROM resumen r LEFT JOIN favoritos f ON f.cliente_id = r.cliente_id
     )
     INSERT INTO costumbres (cliente_id, negocio_id, visitas_periodo, dias_distintos, ultima_visita, frecuencia_dias,
                             minuto_habitual, favorito, fiel, se_va, calculado_en)
     SELECT cliente_id, negocio_activo(), visitas_periodo, dias_distintos, ultima_visita, round(frecuencia::numeric, 2),
       CASE WHEN dias_distintos >= 3 THEN mediana::int END,
       favorito,
       dias_periodo >= fiel_visitas,
       -- Se está yendo: lleva sin venir el triple de su costumbre (al menos 3 días).
       dias_distintos >= 3 AND frecuencia IS NOT NULL
         AND extract(epoch FROM $1::timestamptz - ultima_visita) / 86400 > GREATEST(3 * frecuencia, 3),
       $1::timestamptz
     FROM calculo
     ON CONFLICT (cliente_id) DO UPDATE SET
       visitas_periodo = EXCLUDED.visitas_periodo, dias_distintos = EXCLUDED.dias_distintos,
       ultima_visita = EXCLUDED.ultima_visita, frecuencia_dias = EXCLUDED.frecuencia_dias,
       minuto_habitual = EXCLUDED.minuto_habitual, favorito = EXCLUDED.favorito,
       fiel = EXCLUDED.fiel, se_va = EXCLUDED.se_va, calculado_en = EXCLUDED.calculado_en`,
    [ahora],
  );
  return rowCount ?? 0;
}
