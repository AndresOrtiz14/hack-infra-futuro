import { z } from 'zod';
import type { ItemVenta, VentaNormalizada } from './motor.js';
import { normalizarTelefono } from './telefono.js';

const SIN_CATEGORIA = 'Sin categoría';
const peso = (n: unknown) => Math.round(Number(n) || 0);
const telefonoDe = (valor: unknown) => (typeof valor === 'string' ? normalizarTelefono(valor) : null);

const esquemaGenerico = z.object({
  externo_id: z.string().min(1),
  fecha: z.iso.datetime({ offset: true }),
  total: z.number().int(),
  canal: z.string().min(1).default('local'),
  medio_pago: z.string().min(1).default('sin dato'),
  local: z.string().min(1).default('principal'),
  anulada: z.boolean().default(false),
  codigo_cliente: z.string().nullish(),
  telefono_cliente: z.string().nullish(),
  items: z.array(z.object({
    sku: z.string().nullish(),
    nombre: z.string().min(1),
    categoria: z.string().min(1).default(SIN_CATEGORIA),
    cantidad: z.number().positive(),
    precio_unitario: z.number().int(),
    total: z.number().int(),
  })).min(1),
});

export function desdeGenerica(cuerpo: unknown): VentaNormalizada {
  const venta = esquemaGenerico.parse(cuerpo);
  return { ...venta, telefono_cliente: telefonoDe(venta.telefono_cliente) };
}

// Fudo responde JSON:API: la venta trae referencias y el detalle viene en `included`.
interface Recurso {
  id: string;
  type: string;
  attributes?: Record<string, any>;
  relationships?: Record<string, { data?: { id: string; type: string } | { id: string; type: string }[] | null }>;
}

const CANALES_FUDO: Record<string, string> = { 'EAT-IN': 'salon', TAKEAWAY: 'para llevar', DELIVERY: 'delivery' };

export function desdeFudo(venta: Recurso, incluidos: Recurso[], local = 'principal'): VentaNormalizada | null {
  const estado = venta.attributes?.saleState;
  if (estado !== 'CLOSED' && estado !== 'CANCELED') return null;
  const buscar = (ref?: { id: string; type: string } | null) =>
    ref ? incluidos.find((r) => r.id === ref.id && r.type === ref.type) : undefined;
  const lista = (r: Recurso | undefined, nombre: string) => {
    const data = r?.relationships?.[nombre]?.data;
    return (Array.isArray(data) ? data : []).map(buscar).filter((x): x is Recurso => Boolean(x));
  };
  const uno = (r: Recurso | undefined, nombre: string) => {
    const data = r?.relationships?.[nombre]?.data;
    return Array.isArray(data) ? undefined : buscar(data);
  };

  const items: ItemVenta[] = lista(venta, 'items')
    .filter((item) => !item.attributes?.canceled)
    .map((item) => {
      const producto = uno(item, 'product');
      const cantidad = Number(item.attributes?.quantity) || 0;
      const precio = peso(item.attributes?.price);
      return {
        sku: producto?.id ?? null,
        nombre: producto?.attributes?.name ?? 'Producto',
        categoria: uno(producto, 'productCategory')?.attributes?.name ?? SIN_CATEGORIA,
        cantidad,
        precio_unitario: precio,
        total: peso(cantidad * precio),
      };
    });
  const pagos = lista(venta, 'payments').filter((pago) => !pago.attributes?.canceled);
  const medios = [...new Set(pagos.map((pago) => uno(pago, 'paymentMethod')?.attributes?.name).filter(Boolean))];

  return {
    externo_id: venta.id,
    fecha: new Date(venta.attributes?.closedAt ?? venta.attributes?.createdAt).toISOString(),
    total: peso(venta.attributes?.total),
    canal: CANALES_FUDO[venta.attributes?.saleType] ?? 'local',
    medio_pago: medios.join(' + ') || 'sin dato',
    local,
    anulada: estado === 'CANCELED',
    telefono_cliente: telefonoDe(uno(venta, 'customer')?.attributes?.phone),
    items,
  };
}

/** Toteat entrega un registro por pago: una orden pagada en dos partes llega dos veces. */
export function desdeToteat(pagos: Record<string, any>[], local = 'principal'): VentaNormalizada[] {
  const porOrden = new Map<string, Record<string, any>[]>();
  for (const pago of pagos) {
    const clave = String(pago.orderId);
    porOrden.set(clave, [...(porOrden.get(clave) ?? []), pago]);
  }
  return [...porOrden.entries()].map(([orden, registros]) => {
    const anulada = registros.some((r) => r.fiscalType === 'NC');
    const base = registros.find((r) => r.fiscalType !== 'NC') ?? registros[0]!;
    const items: ItemVenta[] = (base.products ?? []).map((p: Record<string, any>) => {
      const cantidad = Number(p.quantity) || 0;
      const precio = peso(p.netPrice); // pese al nombre, Toteat documenta este precio como bruto
      return {
        sku: p.id != null ? String(p.id) : null,
        nombre: p.name ?? 'Producto',
        categoria: p.hierarchyName ?? SIN_CATEGORIA,
        cantidad,
        precio_unitario: precio,
        total: peso(cantidad * precio),
      };
    });
    const medios = [...new Set(registros.flatMap((r) => (r.paymentForms ?? []).map((f: any) => f.name)).filter(Boolean))];
    return {
      externo_id: orden,
      fecha: new Date(base.dateClosed ?? base.dateOpen).toISOString(),
      total: anulada ? peso(base.total) : registros.reduce((suma, r) => suma + peso(r.total), 0),
      canal: 'local', // /sales no informa el canal
      medio_pago: medios.join(' + ') || 'sin dato',
      local: base.store?.external_id ?? base.store?.id ?? local,
      anulada,
      telefono_cliente: telefonoDe(base.client?.phones?.[0]),
      items,
    };
  });
}
