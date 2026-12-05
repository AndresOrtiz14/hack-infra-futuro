import { comoNegocio, comoSistema, enTransaccion, pool, type Tx } from './db.js';

export type TipoAviso = 'sello' | 'primer_sello' | 'mitad' | 'falta_uno' | 'premio'
  | 'premio_por_vencer' | 'sellos_por_vencer' | 'cumpleanos' | 'oferta' | 'manual';

/** Las ofertas son publicidad: piden permiso de marketing, respetan el tope y no le llegan al grupo de control. */
export const ES_PUBLICIDAD: ReadonlySet<TipoAviso> = new Set(['oferta', 'manual']);
export const TOPE_SEMANAL = 2;
const MAX_INTENTOS = 5;

export interface NuevoAviso {
  negocioId: string;
  clienteId: string;
  tipo: TipoAviso;
  mensaje: string;
  clave: string;
  para?: Date | string;
}

/** Deja un aviso en la cola. Si ya existe uno igual (mismo tipo y clave), no hace nada. */
export async function encolar(aviso: NuevoAviso, tx?: Tx): Promise<boolean> {
  const sql = `INSERT INTO avisos (negocio_id, cliente_id, tipo, mensaje, clave, programado_para)
               VALUES ($1,$2,$3,$4,$5,COALESCE($6::timestamptz, now())) ON CONFLICT DO NOTHING`;
  const valores = [aviso.negocioId, aviso.clienteId, aviso.tipo, aviso.mensaje.slice(0, 180), aviso.clave, aviso.para ?? null];
  const { rowCount } = tx ? await tx.query(sql, valores) : await pool.query(sql, valores);
  return Boolean(rowCount);
}

export interface EventoSellos {
  programaId: string;
  premio: string;
  meta: number;
  antes: number;
  ganados: number;
  premiosEmitidos: number;
  despues: number;
  /** Cuántas veces se reinició la tarjeta (premios y vencimientos): identifica el ciclo actual. */
  ciclo: number;
}

/**
 * Decide qué avisa una compra. Suena uno solo, el más importante: premio, pasó
 * la mitad, primer sello o cada sello si el local lo activó. "Te falta uno" se
 * programa aparte, para su hora habitual del día siguiente.
 */
export async function avisosDeCompra(tx: Tx, negocioId: string, clienteId: string, compraId: string, eventos: EventoSellos[]): Promise<void> {
  const { rows } = await tx.query(
    `SELECT c.acepto_datos_en, n.nombre, n.avisar_cada_sello, n.zona_horaria, k.minuto_habitual,
       (SELECT COUNT(DISTINCT m.compra_id) FROM movimientos_sellos m WHERE m.cliente_id = c.id AND m.motivo = 'compra')::int AS compras_con_sello
     FROM clientes c JOIN negocios n ON n.id = c.negocio_id LEFT JOIN costumbres k ON k.cliente_id = c.id
     WHERE c.id = $1`,
    [clienteId],
  );
  const cliente = rows[0];
  if (!cliente?.acepto_datos_en) return;
  const conSellos = eventos.filter((e) => e.ganados > 0);
  if (conSellos.length === 0) return;

  const premio = conSellos.find((e) => e.premiosEmitidos > 0);
  const mitad = conSellos.find((e) => e.antes < Math.ceil(e.meta / 2) && e.antes + e.ganados >= Math.ceil(e.meta / 2) && e.antes + e.ganados < e.meta);
  const base = { negocioId, clienteId, clave: `compra:${compraId}` };
  if (premio) await encolar({ ...base, tipo: 'premio', mensaje: `Ganaste ${premio.premio}. Muestra tu tarjeta al pagar para cobrarlo.` }, tx);
  else if (mitad) await encolar({ ...base, tipo: 'mitad', mensaje: `Pasaste la mitad: llevas ${mitad.despues} de ${mitad.meta} sellos para ${mitad.premio}.` }, tx);
  else if (cliente.compras_con_sello === 1) await encolar({ ...base, tipo: 'primer_sello', mensaje: `Sumaste tu primer sello en ${cliente.nombre}.` }, tx);
  else if (cliente.avisar_cada_sello) {
    const e = conSellos[0]!;
    await encolar({ ...base, tipo: 'sello', mensaje: `Sumaste ${e.ganados === 1 ? 'un sello' : `${e.ganados} sellos`}: llevas ${e.despues} de ${e.meta}.` }, tx);
  }

  for (const e of conSellos.filter((x) => x.despues === x.meta - 1)) {
    const mensaje = `Te falta 1 sello para ${e.premio}.`;
    await encolar({
      negocioId, clienteId, tipo: 'falta_uno', mensaje,
      clave: `ciclo:${e.programaId}:${e.ciclo}`,
      para: await mananaASuHora(tx, cliente.zona_horaria, cliente.minuto_habitual),
    }, tx);
    await tx.query('UPDATE clientes SET texto_cercania = $2, tarjeta_cambiada_en = now() WHERE id = $1', [clienteId, mensaje]);
  }
}

/** Mañana, 30 minutos antes de su hora habitual; sin costumbre conocida, a las 11:00. */
async function mananaASuHora(tx: Tx, zona: string, minuto: number | null): Promise<string> {
  const { rows } = await tx.query(
    `SELECT ((date_trunc('day', now() AT TIME ZONE $1) + interval '1 day' + make_interval(mins => $2)) AT TIME ZONE $1) AS para`,
    [zona, minuto === null ? 660 : Math.max(minuto - 30, 480)],
  );
  return rows[0].para;
}

// Entrega

export interface AvisoEnCola {
  id: string;
  negocio_id: string;
  cliente_id: string;
  tipo: TipoAviso;
  mensaje: string;
  clave: string;
  intentos: number;
  canales_ok: string[];
}

/** Recibe el aviso y una forma de anotar cada canal que ya lo recibió, para no repetirlo al reintentar. */
export type Entrega = (aviso: AvisoEnCola, listo: (canal: string) => Promise<void>) => Promise<void>;

let entrega: Entrega = async () => {};
/** La conexión real con Apple y Google se instala al iniciar; las pruebas ponen la suya. */
export const configurarEntrega = (nueva: Entrega) => { entrega = nueva; };

/** Los avisos programados se revisan al salir: si ya no son ciertos, no salen. */
async function sigueVigente(tx: Tx, aviso: AvisoEnCola): Promise<boolean> {
  const [prefijo, programaId] = aviso.clave.split(':');
  if (aviso.tipo === 'falta_uno' && prefijo === 'ciclo') {
    const { rows } = await tx.query(
      `SELECT COALESCE(SUM(m.delta), 0)::int = p.meta - 1 AS vigente FROM programas p
       LEFT JOIN movimientos_sellos m ON m.programa_id = p.id AND m.cliente_id = $1 WHERE p.id = $2 GROUP BY p.meta`,
      [aviso.cliente_id, programaId],
    );
    return Boolean(rows[0]?.vigente);
  }
  if (aviso.tipo === 'premio_por_vencer' && prefijo === 'premio') {
    const { rows } = await tx.query(`SELECT 1 FROM premios WHERE id = $1 AND estado = 'disponible' AND vence_en > now()`, [programaId]);
    return rows.length > 0;
  }
  if (aviso.tipo === 'sellos_por_vencer') {
    const { rows } = await tx.query(
      `SELECT COALESCE(SUM(m.delta), 0) > 0 AND NOT EXISTS (
         SELECT 1 FROM compras v WHERE v.cliente_id = $1 AND NOT v.anulada AND v.creado_en > a.creado_en) AS vigente
       FROM avisos a LEFT JOIN movimientos_sellos m ON m.cliente_id = a.cliente_id AND m.programa_id::text = $2
       WHERE a.id = $3 GROUP BY a.creado_en`,
      [aviso.cliente_id, prefijo, aviso.id],
    );
    return Boolean(rows[0]?.vigente);
  }
  return true;
}

/** Por qué un aviso no debe salir, o null si puede salir. */
async function motivoParaOmitir(tx: Tx, aviso: AvisoEnCola): Promise<string | null> {
  // Un cliente a la vez: así dos copias del servicio no se saltan el tope contando al mismo tiempo.
  const { rows } = await tx.query(
    'SELECT acepto_datos_en, acepto_marketing_en, grupo_control FROM clientes WHERE id = $1 FOR NO KEY UPDATE',
    [aviso.cliente_id],
  );
  const cliente = rows[0];
  if (!cliente?.acepto_datos_en) return 'sin_tarjeta';
  if (!(await sigueVigente(tx, aviso))) return 'ya_no_aplica';
  if (!ES_PUBLICIDAD.has(aviso.tipo)) return null;
  if (!cliente.acepto_marketing_en) return 'sin_permiso_marketing';
  if (cliente.grupo_control) return 'grupo_control';
  const { rows: enviados } = await tx.query(
    `SELECT COUNT(*)::int AS n FROM avisos WHERE cliente_id = $1 AND tipo = ANY($2) AND estado IN ('enviando','enviado')
       AND reclamado_en > now() - interval '7 days'`,
    [aviso.cliente_id, [...ES_PUBLICIDAD]],
  );
  return enviados[0].n >= TOPE_SEMANAL ? 'tope_semanal' : null;
}

/**
 * Despacha los avisos vencidos. Reclama cada uno con SKIP LOCKED, así varias
 * copias del servicio nunca mandan el mismo. Si la entrega falla, reintenta con
 * espera creciente; al quinto intento lo da por fallido.
 */
export async function despachar(limite = 50): Promise<{ enviados: number; omitidos: number; fallidos: number }> {
  const resultado = { enviados: 0, omitidos: 0, fallidos: 0 };
  await comoSistema(() => pool.query(
    `UPDATE avisos SET estado = 'pendiente' WHERE estado = 'enviando' AND reclamado_en < now() - interval '10 minutes'`,
  ));
  const { rows: negocios } = await comoSistema(() => pool.query<{ negocio_id: string }>(
    `SELECT DISTINCT negocio_id FROM avisos WHERE estado = 'pendiente' AND programado_para <= now()`,
  ));
  for (const { negocio_id: negocioId } of negocios) {
    // Un negocio con problemas no frena los avisos de los demás.
    await comoNegocio(negocioId, async () => {
      const reclamados: AvisoEnCola[] = await enTransaccion(async (tx) => {
        const { rows } = await tx.query<AvisoEnCola>(
          `SELECT id, negocio_id, cliente_id, tipo, mensaje, clave, intentos, canales_ok FROM avisos
           WHERE estado = 'pendiente' AND programado_para <= now()
           ORDER BY programado_para LIMIT $1 FOR UPDATE SKIP LOCKED`,
          [limite],
        );
        const salen: AvisoEnCola[] = [];
        for (const aviso of rows) {
          const motivo = await motivoParaOmitir(tx, aviso);
          if (motivo) {
            await tx.query(`UPDATE avisos SET estado = 'omitido', motivo_omision = $2 WHERE id = $1`, [aviso.id, motivo]);
            resultado.omitidos += 1;
            continue;
          }
          await tx.query(`UPDATE avisos SET estado = 'enviando', reclamado_en = now(), intentos = intentos + 1 WHERE id = $1`, [aviso.id]);
          salen.push({ ...aviso, intentos: aviso.intentos + 1 });
        }
        return salen;
      });
      for (const aviso of reclamados) {
        try {
          await entrega(aviso, async (canal) => {
            await pool.query('UPDATE avisos SET canales_ok = array_append(canales_ok, $2) WHERE id = $1 AND NOT ($2 = ANY(canales_ok))', [aviso.id, canal]);
          });
          await pool.query(`UPDATE avisos SET estado = 'enviado', enviado_en = now(), ultimo_error = NULL WHERE id = $1`, [aviso.id]);
          resultado.enviados += 1;
        } catch (error: any) {
          const agotado = aviso.intentos >= MAX_INTENTOS;
          await pool.query(
            `UPDATE avisos SET estado = $2, ultimo_error = $3,
               programado_para = now() + make_interval(mins => power(2, intentos)::int) WHERE id = $1`,
            [aviso.id, agotado ? 'fallido' : 'pendiente', String(error?.message ?? error).slice(0, 300)],
          );
          if (agotado) resultado.fallidos += 1;
        }
      }
    }).catch((error) => console.error(`No se pudieron despachar avisos del negocio ${negocioId}`, error));
  }
  return resultado;
}
