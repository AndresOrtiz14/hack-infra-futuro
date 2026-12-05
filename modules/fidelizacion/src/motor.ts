import { comoNegocio, comoSistema, enTransaccion, pool, type Tx } from './db.js';
import { avisosDeCompra, type EventoSellos } from './avisos.js';
import { nuevaClaveCanje } from './seguridad.js';

export interface ItemVenta {
  sku?: string | null;
  nombre: string;
  categoria: string;
  cantidad: number;
  precio_unitario: number;
  total: number;
}

/** La forma única de una venta, venga del sistema que venga. */
export interface VentaNormalizada {
  externo_id: string;
  fecha: string;
  total: number;
  canal: string;
  medio_pago: string;
  local: string;
  anulada: boolean;
  codigo_cliente?: string | null;
  telefono_cliente?: string | null;
  items: ItemVenta[];
}

export interface Conexion {
  id: string;
  negocio_id: string;
  tipo: string;
}

interface Programa {
  id: string;
  nombre: string;
  premio: string;
  meta: number;
  modo: 'por_compra' | 'por_unidad';
  categoria: string | null;
  canal: string | null;
  monto_minimo: number;
  sellos_iniciales: number;
  vigencia_sellos_dias: number;
  vigencia_premio_dias: number;
}

type ReglaSellos = Pick<Programa, 'modo' | 'categoria' | 'canal' | 'monto_minimo'>;

const igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Cuántos sellos gana una compra en un programa. Lo regalado (total 0) no suma. */
export function sellosGanados(programa: ReglaSellos, venta: Pick<VentaNormalizada, 'canal' | 'items'>): number {
  if (programa.canal && !igual(programa.canal, venta.canal)) return 0;
  const pagados = venta.items.filter((item) => item.total > 0);
  const items = programa.categoria
    ? pagados.filter((item) => igual(item.categoria, programa.categoria!))
    : pagados;
  const monto = items.reduce((suma, item) => suma + item.total, 0);
  if (items.length === 0 || monto < programa.monto_minimo) return 0;
  if (programa.modo === 'por_compra') return 1;
  return Math.floor(items.reduce((suma, item) => suma + item.cantidad, 0));
}

async function bloquearCliente(tx: Tx, clienteId: string): Promise<void> {
  // NO KEY: insertar la compra ya tomó un candado de llave sobre el cliente, y FOR UPDATE choca con él en un deadlock.
  await tx.query('SELECT 1 FROM clientes WHERE id = $1 FOR NO KEY UPDATE', [clienteId]);
}

async function saldo(tx: Tx, clienteId: string, programaId: string): Promise<number> {
  const { rows } = await tx.query(
    'SELECT COALESCE(SUM(delta), 0)::int AS saldo FROM movimientos_sellos WHERE cliente_id = $1 AND programa_id = $2',
    [clienteId, programaId],
  );
  return rows[0].saldo;
}

/**
 * Vence los sellos si pasó el plazo desde la última compra del cliente, en
 * cualquier programa: cada compra renueva todos sus sellos.
 */
async function vencerSiCorresponde(tx: Tx, clienteId: string, programa: Programa, ahora: string | Date, compraActual: string | null): Promise<void> {
  const actual = await saldo(tx, clienteId, programa.id);
  if (actual <= 0) return;
  const { rows } = await tx.query(
    `SELECT GREATEST(
       (SELECT MAX(fecha) FROM compras WHERE cliente_id = $1 AND NOT anulada AND id IS DISTINCT FROM $2),
       (SELECT MAX(creado_en) FROM movimientos_sellos WHERE cliente_id = $1 AND motivo IN ('inicial', 'manual'))
     ) + make_interval(days => $3) < $4::timestamptz AS vencido`,
    [clienteId, compraActual, programa.vigencia_sellos_dias, ahora],
  );
  if (!rows[0].vencido) return;
  await tx.query(
    `INSERT INTO movimientos_sellos (cliente_id, programa_id, delta, motivo) VALUES ($1, $2, $3, 'vencimiento')`,
    [clienteId, programa.id, -actual],
  );
}

async function emitirPremios(tx: Tx, clienteId: string, programa: Programa, compraId: string | null): Promise<number> {
  let actual = await saldo(tx, clienteId, programa.id);
  let emitidos = 0;
  while (actual >= programa.meta) {
    emitidos += 1;
    const { rows } = await tx.query(
      `INSERT INTO premios (cliente_id, programa_id, compra_id, vence_en, clave)
       VALUES ($1, $2, $3, now() + make_interval(days => $4), $5) RETURNING id`,
      [clienteId, programa.id, compraId, programa.vigencia_premio_dias, nuevaClaveCanje()],
    );
    await tx.query(
      `INSERT INTO movimientos_sellos (cliente_id, programa_id, compra_id, premio_id, delta, motivo)
       VALUES ($1, $2, $3, $4, $5, 'premio')`,
      [clienteId, programa.id, compraId, rows[0].id, -programa.meta],
    );
    actual -= programa.meta;
  }
  return emitidos;
}

async function otorgarSellos(tx: Tx, negocioId: string, clienteId: string, compraId: string, venta: Pick<VentaNormalizada, 'canal' | 'items' | 'fecha'>): Promise<void> {
  await bloquearCliente(tx, clienteId);
  const { rows: programas } = await tx.query<Programa>(
    'SELECT * FROM programas WHERE negocio_id = $1 AND activo',
    [negocioId],
  );
  const eventos: EventoSellos[] = [];
  for (const programa of programas) {
    await vencerSiCorresponde(tx, clienteId, programa, venta.fecha, compraId);
    const ganados = sellosGanados(programa, venta);
    if (ganados === 0) continue;
    const antes = await saldo(tx, clienteId, programa.id);
    const insertado = await tx.query(
      `INSERT INTO movimientos_sellos (cliente_id, programa_id, compra_id, delta, motivo)
       VALUES ($1, $2, $3, $4, 'compra') ON CONFLICT DO NOTHING`,
      [clienteId, programa.id, compraId, ganados],
    );
    if (!insertado.rowCount) continue;
    const premiosEmitidos = await emitirPremios(tx, clienteId, programa, compraId);
    const { rows } = await tx.query(
      `SELECT COUNT(*)::int AS n FROM movimientos_sellos WHERE cliente_id = $1 AND programa_id = $2 AND motivo IN ('premio','vencimiento')`,
      [clienteId, programa.id],
    );
    eventos.push({
      programaId: programa.id, premio: programa.premio, meta: programa.meta, antes, ganados, premiosEmitidos,
      despues: await saldo(tx, clienteId, programa.id), ciclo: rows[0].n,
    });
  }
  await avisosDeCompra(tx, negocioId, clienteId, compraId, eventos);
}

/**
 * Devuelve los sellos de una compra anulada. Si eso deja el saldo bajo cero se
 * retira un premio sin canjear; si ya se canjeó, el saldo queda negativo y las
 * próximas compras lo pagan.
 */
async function revertirSellos(tx: Tx, clienteId: string, compraId: string): Promise<void> {
  await bloquearCliente(tx, clienteId);
  const { rows: ganados } = await tx.query(
    `SELECT m.programa_id, m.delta, p.meta FROM movimientos_sellos m
     JOIN programas p ON p.id = m.programa_id
     WHERE m.compra_id = $1 AND m.motivo = 'compra'`,
    [compraId],
  );
  for (const { programa_id: programaId, delta, meta } of ganados) {
    const insertado = await tx.query(
      `INSERT INTO movimientos_sellos (cliente_id, programa_id, compra_id, delta, motivo)
       VALUES ($1, $2, $3, $4, 'anulacion') ON CONFLICT DO NOTHING`,
      [clienteId, programaId, compraId, -delta],
    );
    if (!insertado.rowCount) continue;
    let actual = await saldo(tx, clienteId, programaId);
    while (actual < 0) {
      const { rows } = await tx.query(
        `UPDATE premios SET estado = 'revertido' WHERE id = (
           SELECT id FROM premios WHERE cliente_id = $1 AND programa_id = $2 AND estado = 'disponible'
             AND descripcion IS NULL -- un regalo (cumpleaños) no se ganó con sellos: anular no lo toca
           ORDER BY emitido_en DESC LIMIT 1 FOR UPDATE
         ) RETURNING id`,
        [clienteId, programaId],
      );
      if (!rows[0]) break;
      await tx.query(
        `INSERT INTO movimientos_sellos (cliente_id, programa_id, compra_id, premio_id, delta, motivo)
         VALUES ($1, $2, $3, $4, $5, 'premio_revertido')`,
        [clienteId, programaId, compraId, rows[0].id, meta],
      );
      actual += meta;
    }
  }
}

async function buscarCliente(tx: Tx, negocioId: string, venta: VentaNormalizada): Promise<string | null> {
  if (venta.codigo_cliente) {
    const { rows } = await tx.query('SELECT id FROM clientes WHERE negocio_id = $1 AND codigo = $2', [negocioId, venta.codigo_cliente]);
    if (rows[0]) return rows[0].id;
  }
  if (venta.telefono_cliente) {
    const { rows } = await tx.query('SELECT id FROM clientes WHERE negocio_id = $1 AND telefono = $2', [negocioId, venta.telefono_cliente]);
    if (rows[0]) return rows[0].id;
  }
  return null;
}

export interface ResultadoVenta {
  compra_id: string;
  cliente_id: string | null;
  duplicada: boolean;
}

/** Guarda una venta una sola vez. Reenviarla no suma de nuevo; reenviarla anulada la anula. */
export async function registrarVenta(conexion: Conexion, venta: VentaNormalizada, original: unknown): Promise<ResultadoVenta> {
  return enTransaccion(async (tx) => {
    const clienteId = await buscarCliente(tx, conexion.negocio_id, venta);
    const { rows } = await tx.query(
      `INSERT INTO compras (negocio_id, conexion_id, cliente_id, externo_id, fecha, total, canal, medio_pago, local, anulada, original)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
       ON CONFLICT (conexion_id, externo_id) DO NOTHING RETURNING id`,
      [conexion.negocio_id, conexion.id, clienteId, venta.externo_id, venta.fecha, venta.total, venta.canal, venta.medio_pago, venta.local, venta.anulada, JSON.stringify(original)],
    );

    if (!rows[0]) {
      const { rows: existentes } = await tx.query(
        'SELECT id, cliente_id, anulada FROM compras WHERE conexion_id = $1 AND externo_id = $2 FOR UPDATE',
        [conexion.id, venta.externo_id],
      );
      const existente = existentes[0];
      if (venta.anulada && !existente.anulada) {
        await tx.query('UPDATE compras SET anulada = true WHERE id = $1', [existente.id]);
        if (existente.cliente_id) await revertirSellos(tx, existente.cliente_id, existente.id);
      }
      return { compra_id: existente.id, cliente_id: existente.cliente_id, duplicada: true };
    }

    const compraId: string = rows[0].id;
    for (const item of venta.items) {
      await tx.query(
        `INSERT INTO compra_items (compra_id, sku, nombre, categoria, cantidad, precio_unitario, total)
         VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [compraId, item.sku ?? null, item.nombre, item.categoria, item.cantidad, item.precio_unitario, item.total],
      );
    }
    if (clienteId && !venta.anulada) await otorgarSellos(tx, conexion.negocio_id, clienteId, compraId, venta);
    return { compra_id: compraId, cliente_id: clienteId, duplicada: false };
  });
}

export class ErrorDeNegocio extends Error {}

/** Liga una venta ya recibida a un cliente: se digitó su ID después de cobrar. */
export async function vincularCompra(negocioId: string, compraId: string, codigo: string): Promise<string> {
  return enTransaccion(async (tx) => {
    const { rows: clientes } = await tx.query('SELECT id FROM clientes WHERE negocio_id = $1 AND codigo = $2', [negocioId, codigo]);
    if (!clientes[0]) throw new ErrorDeNegocio('Ese ID no corresponde a un cliente de este negocio.');
    const clienteId: string = clientes[0].id;
    const { rows } = await tx.query(
      `UPDATE compras SET cliente_id = $1 WHERE id = $2 AND negocio_id = $3 AND cliente_id IS NULL AND NOT anulada RETURNING canal, fecha`,
      [clienteId, compraId, negocioId],
    );
    if (!rows[0]) throw new ErrorDeNegocio('Esa venta ya tiene cliente, está anulada o no existe.');
    const { rows: items } = await tx.query('SELECT categoria, cantidad::float AS cantidad, total, nombre, precio_unitario FROM compra_items WHERE compra_id = $1', [compraId]);
    await otorgarSellos(tx, negocioId, clienteId, compraId, { canal: rows[0].canal, fecha: rows[0].fecha, items });
    return clienteId;
  });
}

export const MAX_SELLOS_A_MANO = 5;

/**
 * Suma sellos desde la Caja, sin una venta detrás. Cuenta como visita: renueva el plazo de los sellos,
 * entrega el premio al llegar a la meta y avisa igual que una compra. Queda a nombre de quien lo hizo.
 */
export async function sumarSellosAMano(negocioId: string, clienteId: string, programaId: string, cantidad: number, usuarioId: string | null): Promise<{ premios: number; saldo: number }> {
  if (!Number.isInteger(cantidad) || cantidad < 1 || cantidad > MAX_SELLOS_A_MANO) throw new ErrorDeNegocio(`Se suman de 1 a ${MAX_SELLOS_A_MANO} sellos a la vez.`);
  return enTransaccion(async (tx) => {
    const { rows: clientes } = await tx.query('SELECT acepto_datos_en FROM clientes WHERE id = $1 AND negocio_id = $2', [clienteId, negocioId]);
    if (!clientes[0]) throw new ErrorDeNegocio('Ese cliente no es de este local.');
    if (!clientes[0].acepto_datos_en) throw new ErrorDeNegocio('Todavía no activa su tarjeta. Pídele que revise su correo.');
    await bloquearCliente(tx, clienteId);
    const { rows: programas } = await tx.query<Programa>('SELECT * FROM programas WHERE id = $1 AND negocio_id = $2 AND activo', [programaId, negocioId]);
    const programa = programas[0];
    if (!programa) throw new ErrorDeNegocio('Ese programa ya no está activo.');
    await vencerSiCorresponde(tx, clienteId, programa, new Date(), null);
    const antes = await saldo(tx, clienteId, programa.id);
    const { rows: mov } = await tx.query(
      `INSERT INTO movimientos_sellos (cliente_id, programa_id, delta, motivo, usuario_id) VALUES ($1, $2, $3, 'manual', $4) RETURNING id`,
      [clienteId, programa.id, cantidad, usuarioId],
    );
    const premios = await emitirPremios(tx, clienteId, programa, null);
    const { rows } = await tx.query(
      `SELECT COUNT(*)::int AS n FROM movimientos_sellos WHERE cliente_id = $1 AND programa_id = $2 AND motivo IN ('premio','vencimiento')`,
      [clienteId, programa.id],
    );
    const despues = await saldo(tx, clienteId, programa.id);
    // Los avisos se escriben como los de una compra; la clave es el movimiento, para que no se repitan.
    await avisosDeCompra(tx, negocioId, clienteId, `manual-${mov[0].id}`, [{
      programaId: programa.id, premio: programa.premio, meta: programa.meta, antes, ganados: cantidad, premiosEmitidos: premios, despues, ciclo: rows[0].n,
    }]);
    return { premios, saldo: despues };
  });
}

/** Canjea un premio vigente. Exige la clave que solo se ve en la tarjeta del cliente. */
export async function canjearPremio(negocioId: string, premioId: string, clave: string, usuarioId: string | null = null): Promise<string> {
  const { rows } = await pool.query(
    `UPDATE premios p SET estado = 'canjeado', canjeado_en = now(), canjeado_por = $4
     FROM clientes c WHERE p.cliente_id = c.id AND c.negocio_id = $1 AND p.id = $2
       AND p.estado = 'disponible' AND p.vence_en > now() AND p.clave = $3
     RETURNING p.cliente_id`,
    [negocioId, premioId, clave, usuarioId],
  );
  if (!rows[0]) throw new ErrorDeNegocio('La clave no calza, o el premio ya se canjeó o venció.');
  return rows[0].cliente_id;
}

export interface Aceptacion {
  marketing: boolean;
  cumple_dia?: number | null;
  cumple_mes?: number | null;
}

/** El cliente acepta desde su correo: ahí parte su tarjeta y recibe los sellos regalados, una sola vez. */
export async function activarCliente(clienteId: string, aceptacion: Aceptacion): Promise<void> {
  await enTransaccion(async (tx) => {
    const { rows } = await tx.query(
      `UPDATE clientes SET acepto_datos_en = now(),
         acepto_marketing_en = CASE WHEN $2 THEN now() END, cumple_dia = $3, cumple_mes = $4
       WHERE id = $1 AND acepto_datos_en IS NULL RETURNING negocio_id`,
      [clienteId, aceptacion.marketing, aceptacion.cumple_dia ?? null, aceptacion.cumple_mes ?? null],
    );
    if (!rows[0]) return;
    const { rows: programas } = await tx.query<Programa>('SELECT * FROM programas WHERE negocio_id = $1 AND activo AND sellos_iniciales > 0', [rows[0].negocio_id]);
    for (const programa of programas) {
      await tx.query(
        `INSERT INTO movimientos_sellos (cliente_id, programa_id, delta, motivo) VALUES ($1, $2, $3, 'inicial') ON CONFLICT DO NOTHING`,
        [clienteId, programa.id, programa.sellos_iniciales],
      );
      await emitirPremios(tx, clienteId, programa, null);
    }
  });
}

/** Tarea diaria: vence premios y sellos, negocio por negocio. Devuelve los clientes cuya tarjeta cambió. */
export async function vencerTodo(ahora: Date = new Date()): Promise<string[]> {
  const { rows: negocios } = await comoSistema(() => pool.query<{ id: string }>('SELECT id FROM negocios'));
  const cambiados = new Set<string>();
  for (const { id } of negocios) {
    await comoNegocio(id, async () => {
      const { rows: premios } = await pool.query(
        `UPDATE premios SET estado = 'vencido' WHERE estado = 'disponible' AND vence_en <= $1 RETURNING cliente_id`,
        [ahora],
      );
      for (const premio of premios) cambiados.add(premio.cliente_id);
      const { rows: pendientes } = await pool.query(
        `SELECT cliente_id, programa_id FROM movimientos_sellos GROUP BY cliente_id, programa_id HAVING SUM(delta) > 0`,
      );
      for (const { cliente_id: clienteId, programa_id: programaId } of pendientes) {
        await enTransaccion(async (tx) => {
          await bloquearCliente(tx, clienteId);
          const { rows } = await tx.query<Programa>('SELECT * FROM programas WHERE id = $1', [programaId]);
          const antes = await saldo(tx, clienteId, programaId);
          await vencerSiCorresponde(tx, clienteId, rows[0]!, ahora, null);
          if ((await saldo(tx, clienteId, programaId)) !== antes) cambiados.add(clienteId);
        });
      }
    });
  }
  return [...cambiados];
}
