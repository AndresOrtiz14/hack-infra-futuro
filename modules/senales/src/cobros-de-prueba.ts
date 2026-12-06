// Payku y el banco (Fintoc) de los negocios de prueba (negocios-de-prueba.ts). TODO FICTICIO.
//
// Un negocio de prueba no tiene Payku ni banco de verdad, y sin una fuente de cobros el modelo no lo puede calificar
// entero ("ninguna fuente de cobros conectada"). Se arman desde lo que registró HiGestio, mes a mes:
//   - Payku cobró lo que el sistema de ventas marca con tarjeta (débito y crédito);
//   - al banco llegan el efectivo depositado y lo que abona Payku (menos un 2,9 % de comisión), y salen las compras
//     y los sueldos.
// Así las fuentes calzan entre sí, y el único ruido es el que el negocio trae a propósito (por ejemplo, la panadería
// declaró al SII más de lo que registró en agosto y septiembre). Solo se usa con un RUT de negocioPorRut.
import type { CobroPayku } from './payku.ts';
import type { MovimientoFintoc } from './fintoc.ts';
import type { VentasHiGestio } from './higestio.ts';

const COMISION_PAYKU = 0.029;
const COBROS_POR_MES = 24;

const dos = (n: number) => String(n).padStart(2, '0');
const diasDe = (mes: string) => new Date(Date.UTC(Number(mes.slice(0, 4)), Number(mes.slice(5)), 0)).getUTCDate();

/** Reparte un total en n partes enteras que suman exacto. */
function repartir(total: number, n: number): number[] {
  const base = Math.floor(total / n);
  return Array.from({ length: n }, (_, i) => base + (i < total - base * n ? 1 : 0));
}

/** Los cobros de Payku: lo que HiGestio marca con tarjeta, repartido en el mes. */
export function cobrosDePrueba(v: VentasHiGestio, meses: string[]): CobroPayku[] {
  const cobros: CobroPayku[] = [];
  for (const m of v.meses.filter((x) => meses.includes(x.mes))) {
    const tarjeta = Math.round((m.porMedio.debito ?? 0) + (m.porMedio.credito ?? 0));
    if (tarjeta <= 0) continue;
    repartir(tarjeta, COBROS_POR_MES).forEach((monto, i) => {
      const dia = 1 + Math.floor((i * diasDe(m.mes)) / COBROS_POR_MES);
      cobros.push({
        id: `prueba-${m.mes}-${i}`,
        status: 'success',
        created_at: `${m.mes}-${dos(dia)} ${dos(10 + (i % 9))}:15:00`,
        email: 'cliente@example.com',
        amount: monto,
        order: `prueba-${m.mes}-${i}`,
        subject: 'Venta con tarjeta (negocio de prueba)',
        nullify: null,
      });
    });
  }
  return cobros;
}

function movimiento(id: string, fecha: string, amount: number, description: string): MovimientoFintoc {
  return {
    id, object: 'movement', amount, currency: 'CLP', description, post_date: `${fecha}T12:00:00Z`, transaction_date: null,
    type: amount >= 0 ? 'transfer' : 'other', pending: false, comment: null, document_number: null, reference_id: null,
    transfer_id: null, sender_account: null, recipient_account: null,
  };
}

/** El banco: entra el efectivo depositado y lo que abona Payku; salen compras a proveedores y sueldos. */
export function bancoDePrueba(v: VentasHiGestio, meses: string[]): MovimientoFintoc[] {
  const movs: MovimientoFintoc[] = [];
  for (const m of v.meses.filter((x) => meses.includes(x.mes))) {
    const efectivo = Math.round(m.porMedio.efectivo ?? 0);
    const tarjeta = Math.round((m.porMedio.debito ?? 0) + (m.porMedio.credito ?? 0));
    const ultimo = `${m.mes}-${dos(diasDe(m.mes))}`;
    // El efectivo se deposita cada semana; el total del mes calza con el sistema de ventas.
    repartir(efectivo, 4).forEach((monto, i) => monto > 0 && movs.push(movimiento(`prueba-dep-${m.mes}-${i}`, `${m.mes}-${dos(7 * i + 6)}`, monto, 'DEPOSITO EN EFECTIVO')));
    if (tarjeta > 0) movs.push(movimiento(`prueba-payku-${m.mes}`, ultimo, Math.round(tarjeta * (1 - COMISION_PAYKU)), 'ABONO PAYKU SPA'));
    const ventas = m.total - m.devuelto;
    movs.push(movimiento(`prueba-prov-${m.mes}`, `${m.mes}-10`, -Math.round(ventas * 0.55), 'PAGO PROVEEDORES'));
    movs.push(movimiento(`prueba-sueldos-${m.mes}`, ultimo, -Math.round(ventas * 0.18), 'PAGO REMUNERACIONES'));
    movs.push(movimiento(`prueba-arriendo-${m.mes}`, `${m.mes}-05`, -Math.round(ventas * 0.06), 'PAGO ARRIENDO LOCAL'));
  }
  return movs;
}
