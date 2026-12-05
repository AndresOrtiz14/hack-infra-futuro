import { despachar, encolar, TOPE_SEMANAL } from './avisos.js';
import { calcularCostumbres } from './costumbres.js';
import { comoNegocio, comoSistema, enTransaccion, pool } from './db.js';
import { vencerTodo } from './motor.js';
import { nuevaClaveCanje } from './seguridad.js';
import { avisarApple } from './wallet/apple.js';
import { repartirDiseno } from './wallet/repartir.js';

interface NegocioActivo { id: string; nombre: string; zona_horaria: string; regalo_cumple: string | null }

const negociosActivos = () =>
  comoSistema(() => pool.query<NegocioActivo>(`SELECT id, nombre, zona_horaria, regalo_cumple FROM negocios WHERE estado = 'activo'`)).then((r) => r.rows);

/** La hora local del negocio, en minutos desde medianoche, y su fecha local. */
async function relojLocal(zona: string, ahora: Date): Promise<{ minuto: number; dia: string; diezDeHoy: Date }> {
  const { rows } = await comoSistema(() => pool.query(
    `SELECT (extract(hour FROM $1::timestamptz AT TIME ZONE $2) * 60 + extract(minute FROM $1::timestamptz AT TIME ZONE $2))::int AS minuto,
       to_char($1::timestamptz AT TIME ZONE $2, 'YYYY-MM-DD') AS dia,
       GREATEST($1::timestamptz, (date_trunc('day', $1::timestamptz AT TIME ZONE $2) + interval '10 hours') AT TIME ZONE $2) AS diez`,
    [ahora, zona],
  ));
  return { minuto: rows[0].minuto, dia: rows[0].dia, diezDeHoy: rows[0].diez };
}

/**
 * Corre una tarea una sola vez por día, aunque haya varias copias del servicio.
 * Si falla, libera el día para que el próximo latido la reintente.
 */
export async function unaVezAlDia(nombre: string, dia: string, tarea: () => Promise<unknown>): Promise<void> {
  const { rowCount } = await comoSistema(() => pool.query(
    'INSERT INTO procesos_corridos (nombre, dia) VALUES ($1, $2) ON CONFLICT DO NOTHING', [nombre, dia],
  ));
  if (!rowCount) return;
  try {
    await tarea();
  } catch (error) {
    await comoSistema(() => pool.query('DELETE FROM procesos_corridos WHERE nombre = $1 AND dia = $2', [nombre, dia]));
    console.error(`Falló la tarea ${nombre}; se reintenta en el próximo latido`, error);
  }
}

/** Cada noche: costumbres, avisos de vencimiento y cumpleaños. */
export async function procesoNocturno(negocio: NegocioActivo, ahora: Date = new Date()): Promise<void> {
  const { dia, diezDeHoy } = await relojLocal(negocio.zona_horaria, ahora);
  await comoNegocio(negocio.id, async () => {
    await calcularCostumbres(ahora);

    const { rows: premios } = await pool.query(
      `SELECT r.id, r.cliente_id, COALESCE(r.descripcion, p.premio) AS premio, to_char(r.vence_en AT TIME ZONE $2, 'DD-MM') AS vence
       FROM premios r JOIN programas p ON p.id = r.programa_id
       WHERE r.estado = 'disponible' AND r.vence_en > $1 AND r.vence_en <= $1::timestamptz + interval '5 days'`,
      [ahora, negocio.zona_horaria],
    );
    for (const p of premios) {
      await encolar({ negocioId: negocio.id, clienteId: p.cliente_id, tipo: 'premio_por_vencer', clave: `premio:${p.id}`,
        mensaje: `Tu ${p.premio} vence el ${p.vence}. Te esperamos.`, para: diezDeHoy });
    }

    const { rows: sellos } = await pool.query(
      `WITH saldos AS (
         SELECT cliente_id, programa_id, SUM(delta)::int AS sellos FROM movimientos_sellos GROUP BY 1, 2 HAVING SUM(delta) > 0
       ), ultima AS (
         SELECT c.id AS cliente_id, GREATEST(
           (SELECT MAX(fecha) FROM compras WHERE cliente_id = c.id AND NOT anulada),
           (SELECT MAX(creado_en) FROM movimientos_sellos WHERE cliente_id = c.id AND motivo = 'inicial')) AS en
         FROM clientes c
       )
       SELECT s.cliente_id, s.programa_id, s.sellos, u.en + make_interval(days => p.vigencia_sellos_dias) AS vence
       FROM saldos s JOIN programas p ON p.id = s.programa_id JOIN ultima u ON u.cliente_id = s.cliente_id
       WHERE u.en + make_interval(days => p.vigencia_sellos_dias) > $1
         AND u.en + make_interval(days => p.vigencia_sellos_dias) <= $1::timestamptz + interval '5 days'`,
      [ahora],
    );
    for (const s of sellos) {
      await encolar({ negocioId: negocio.id, clienteId: s.cliente_id, tipo: 'sellos_por_vencer',
        clave: `${s.programa_id}:${new Date(s.vence).toISOString().slice(0, 10)}`,
        mensaje: `Tus ${s.sellos} sellos vencen en pocos días. Una compra los renueva.`, para: diezDeHoy });
    }

    const [, mes, numeroDia] = dia.split('-').map(Number);
    const { rows: cumpleanos } = await pool.query(
      `SELECT id FROM clientes WHERE acepto_datos_en IS NOT NULL AND cumple_mes = $1 AND cumple_dia = $2`, [mes, numeroDia],
    );
    for (const { id } of cumpleanos) {
      await enTransaccion(async (tx) => {
        // El regalo es un premio y necesita un programa; sin programa activo se saluda sin prometer regalo.
        const { rows } = await tx.query(`SELECT id FROM programas WHERE activo ORDER BY creado_en LIMIT 1`);
        const conRegalo = Boolean(negocio.regalo_cumple && rows[0]);
        const regalo = conRegalo ? ` Tu regalo: ${negocio.regalo_cumple}.` : '';
        const nuevo = await encolar({ negocioId: negocio.id, clienteId: id, tipo: 'cumpleanos', clave: `anio:${dia.slice(0, 4)}`,
          mensaje: `Feliz cumpleaños de parte de ${negocio.nombre}.${regalo}`, para: diezDeHoy }, tx);
        if (!nuevo || !conRegalo) return;
        await tx.query(
          `INSERT INTO premios (cliente_id, programa_id, descripcion, vence_en, clave) VALUES ($1, $2, $3, $4::timestamptz + interval '7 days', $5)`,
          [id, rows[0]!.id, negocio.regalo_cumple, ahora, nuevaClaveCanje()],
        );
      });
    }
  });
}

/** Cada mañana: el texto que muestra el teléfono al pasar cerca, distinto para cada cliente. */
export async function procesoMatinal(negocio: NegocioActivo, ahora: Date = new Date()): Promise<string[]> {
  const { dia } = await relojLocal(negocio.zona_horaria, ahora);
  return comoNegocio(negocio.id, async () => {
    const { rows } = await pool.query(
      `WITH saldos AS (SELECT cliente_id, programa_id, SUM(delta)::int AS sellos FROM movimientos_sellos GROUP BY 1, 2)
       SELECT c.id, c.texto_cercania AS actual,
         COALESCE(
           (SELECT 'Tienes ' || COALESCE(r.descripcion, p.premio) || ' esperándote.' FROM premios r JOIN programas p ON p.id = r.programa_id
              WHERE r.cliente_id = c.id AND r.estado = 'disponible' AND r.vence_en > $2 ORDER BY r.vence_en LIMIT 1),
           (SELECT 'Te falta 1 sello para ' || p.premio || '.' FROM saldos s JOIN programas p ON p.id = s.programa_id
              WHERE s.cliente_id = c.id AND p.activo AND s.sellos = p.meta - 1 LIMIT 1),
           -- La oferta al pasar cerca también es publicidad: no se muestra a quien ya llegó al tope de la semana.
           CASE WHEN c.acepto_marketing_en IS NOT NULL AND NOT c.grupo_control
             AND (SELECT COUNT(*) FROM avisos a WHERE a.cliente_id = c.id AND a.tipo IN ('oferta','manual')
                    AND a.estado IN ('enviando','enviado') AND a.reclamado_en > $2::timestamptz - interval '7 days') < $3 THEN
             (SELECT o.titulo FROM ofertas o WHERE o.fecha = $1::date AND o.activa
                AND (lower(o.producto) = lower(k.favorito)
                     OR (o.producto IS NULL AND (o.para = 'todos' OR (o.para = 'fieles' AND k.fiel) OR (o.para = 'se_van' AND k.se_va))))
                ORDER BY (o.producto IS NOT NULL) DESC, o.creado_en LIMIT 1)
           END
         ) AS nuevo
       FROM clientes c LEFT JOIN costumbres k ON k.cliente_id = c.id
       WHERE c.acepto_datos_en IS NOT NULL`,
      [dia, ahora, TOPE_SEMANAL],
    );
    const cambiados = rows.filter((r) => r.nuevo !== r.actual);
    for (const r of cambiados) await pool.query('UPDATE clientes SET texto_cercania = $2, tarjeta_cambiada_en = now() WHERE id = $1', [r.id, r.nuevo]);
    return cambiados.map((r) => r.id as string);
  });
}

/**
 * Cada minuto: a quien suele venir dentro de 15 a 45 minutos le llega la
 * oferta del día que más le calza. Una por día como máximo; el tope semanal y
 * el grupo de control se revisan al despachar.
 */
export async function procesoHoraHabitual(negocio: NegocioActivo, ahora: Date = new Date()): Promise<number> {
  const { minuto, dia } = await relojLocal(negocio.zona_horaria, ahora);
  return comoNegocio(negocio.id, async () => {
    const { rows } = await pool.query(
      `SELECT c.id,
         (SELECT o.titulo FROM ofertas o WHERE o.fecha = $1::date AND o.activa
            AND (lower(o.producto) = lower(k.favorito)
                 OR (o.producto IS NULL AND (o.para = 'todos' OR (o.para = 'fieles' AND k.fiel) OR (o.para = 'se_van' AND k.se_va))))
            ORDER BY (o.producto IS NOT NULL) DESC, o.creado_en LIMIT 1) AS oferta
       FROM clientes c JOIN costumbres k ON k.cliente_id = c.id
       WHERE c.acepto_marketing_en IS NOT NULL AND NOT c.grupo_control AND k.minuto_habitual IS NOT NULL
         AND k.minuto_habitual BETWEEN $2::int + 15 AND $2::int + 44
         AND k.minuto_habitual BETWEEN 510 AND 1290`,
      [dia, minuto],
    );
    let encolados = 0;
    for (const r of rows.filter((x) => x.oferta)) {
      if (await encolar({ negocioId: negocio.id, clienteId: r.id, tipo: 'oferta', clave: `dia:${dia}`, mensaje: r.oferta })) encolados += 1;
    }
    return encolados;
  });
}

/** Quien no aceptó en 30 días se borra: sus compras quedan, sin nombre. */
export async function borrarInscripcionesVencidas(ahora: Date = new Date()): Promise<number> {
  return comoSistema(() => enTransaccion(async (tx) => {
    const { rows } = await tx.query(
      `SELECT id FROM clientes WHERE acepto_datos_en IS NULL AND creado_en < $1::timestamptz - interval '30 days' FOR UPDATE`, [ahora],
    );
    const ids = rows.map((r) => r.id);
    if (ids.length === 0) return 0;
    await tx.query('UPDATE compras SET cliente_id = NULL WHERE cliente_id = ANY($1)', [ids]);
    await tx.query('DELETE FROM movimientos_sellos WHERE cliente_id = ANY($1)', [ids]);
    await tx.query('DELETE FROM premios WHERE cliente_id = ANY($1)', [ids]);
    await tx.query('DELETE FROM apple_registros WHERE serial = ANY($1::text[])', [ids]);
    await tx.query('DELETE FROM clientes WHERE id = ANY($1)', [ids]);
    return ids.length;
  }));
}

/** Un latido por minuto. Cada tarea decide si le toca; las diarias corren una sola vez. */
export async function latido(ahora: Date = new Date()): Promise<void> {
  for (const negocio of await negociosActivos()) {
    // Un negocio con problemas no frena a los demás.
    try {
      const { minuto, dia } = await relojLocal(negocio.zona_horaria, ahora);
      if (minuto >= 180) await unaVezAlDia(`nocturno:${negocio.id}`, dia, () => procesoNocturno(negocio, ahora));
      if (minuto >= 420) {
        await unaVezAlDia(`matinal:${negocio.id}`, dia, async () => {
          for (const id of await procesoMatinal(negocio, ahora)) await comoNegocio(negocio.id, () => avisarApple(id)).catch(() => {});
        });
      }
      // Cada minuto: la ventana es de 30 minutos y la clave del día evita repetir.
      await procesoHoraHabitual(negocio, ahora);
      // Si el local cambió su tarjeta, el diseño nuevo llega a los teléfonos.
      await repartirDiseno(negocio.id);
    } catch (error) {
      console.error(`Falló el latido del negocio ${negocio.id}`, error);
    }
  }
  const { dia } = await relojLocal('America/Santiago', ahora);
  await unaVezAlDia('limpieza', dia, () => borrarInscripcionesVencidas(ahora));
  await unaVezAlDia('vencimientos', dia, () => vencerTodo(ahora));
  await despachar();
}

export function iniciarProcesos(): () => void {
  let corriendo = false;
  const reloj = setInterval(() => {
    if (corriendo) return;
    corriendo = true;
    latido().catch((error) => console.error('Falló el latido', error)).finally(() => { corriendo = false; });
  }, 60_000);
  return () => clearInterval(reloj);
}
