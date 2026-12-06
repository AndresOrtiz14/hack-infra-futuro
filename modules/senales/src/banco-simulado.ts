// Datos del "Banco Simulado" (Apta, 06-12): 8 clientes pyme ficticios con 24 meses de cuenta corriente.
// TODO es inventado: RUT, nombres y montos. Siempre da lo mismo (semillas fijas).
// Los 3 primeros son los negocios de prueba (`NEGOCIOS_DE_PRUEBA`): sus ingresos y egresos salen de las mismas ventas
// y compras que ya cuadran con el SII simulado. Los otros 5 se arman igual, con una receta propia.
// Los números del banco salen de las ventas por medio de pago y de las compras, así que calzan con lo declarado
// al SII, salvo el cliente al que se le puso ruido a propósito (CL-06: deposita poco efectivo).
import { ultimosMeses } from './base.ts';
import { NEGOCIOS_DE_PRUEBA, dv } from './negocios-de-prueba.ts';
import type { Medio } from './negocios-de-prueba.ts';

export const BANCO_SIMULADO = { nombre: 'Banco Simulado' };
export const PRIMER_MES = '2024-12';
export const ULTIMO_MES = '2026-11';
export const MES_INICIAL_CARGADO = '2026-10';

export interface ClienteBanco {
  id: string;
  nombre: string;
  razonSocial: string;
  rut: string;
  rubro: string;
  region: string;
  clienteDesde: string;
  perfil: string;
}
export interface MovimientoBanco { fecha: string; descripcion: string; monto: number; categoria: string }
export interface MesCliente {
  mes: string;
  ingresos: number;
  egresos: number;
  neto: number;
  porCategoria: { ingresos: Record<string, number>; egresos: Record<string, number> };
  ventasSistema: number | null;
  declaradoSii: number;
  efectivoDepositado: number;
  movimientos: MovimientoBanco[];
}

const TEMPORADA_NORMAL = [1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1, 1];
const TEMPORADA_CAFE = [0.9, 0.88, 0.97, 1.02, 1.0, 1.05, 1.08, 1.0, 1.04, 1.0, 1.0, 1.12];
const TEMPORADA_REGALOS = [0.62, 0.55, 0.7, 0.72, 0.8, 0.78, 0.9, 0.75, 0.85, 0.9, 1.25, 1.75];

const rutDe = (cuerpo: number) => `${cuerpo}-${dv(cuerpo)}`;

function azarCon(semilla: number) {
  let s = semilla >>> 0;
  const azar = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return { azar, entre: (a: number, b: number) => a + azar() * (b - a) };
}
const a10 = (x: number) => Math.round(x / 10) * 10;
const a100 = (x: number) => Math.max(100, Math.round(x / 100) * 100);

/** Las ventas de un mes, con IVA, antes de pasar por el banco. */
interface VentaMes { mes: string; bruto: number; sistema: number | null; compras: number }

interface Receta {
  id: string;
  semilla: number;
  perfil: string;
  region: string;
  clienteDesde: string;
  medios: Record<Medio, number>;
  /** Cuánto del efectivo vendido llega al banco (1 = todo). */
  depositoEfectivo: number;
  /** Fracciones de las ventas suavizadas. */
  sueldos: number;
  arriendo: number;
  servicios: number;
  otros: number;
  cuota: number;
  /** Parte de las compras que paga por el banco (el resto lo paga en efectivo, sin pasar por la cuenta). */
  comprasPorBanco?: number;
  /** Egreso extra grande (como una compra de equipos) en los últimos meses: fracción de las ventas. */
  gastoExtra?: { desde: string; fraccion: number };
  /** Para los clientes nuevos: cómo salen las ventas. Los de prueba usan las suyas. */
  ventas?: { mes0: number; crecimiento: number; temporada: number[]; compras: number; sistemaDesde: string | null; meses: number };
  proveedores: string[];
  clientes: string[];
}

const PROVEEDORES_ALMACEN = ['Distribuidora Maipo Alimentos SpA', 'Abarrotes Mayoristas del Sur Ltda', 'Lácteos Valle Verde SpA', 'Bebidas Cordillera Ltda'];
const PROVEEDORES_FERRETERIA = ['Aceros del Pacífico SpA', 'Cementos Bío Sur Ltda', 'Importadora Herrajes Norte SpA', 'Pinturas Arcoíris Ltda'];
const PROVEEDORES_PAN = ['Molinos Ñuble SpA', 'Lácteos y Mantecas del Sur Ltda', 'Insumos Pasteleros Andes SpA', 'Envases Cumbre Ltda'];
const PROVEEDORES_CAFE = ['Tostaduras Raíces SpA', 'Frutas y Verduras La Vega Ltda', 'Lácteos Campo Claro SpA', 'Insumos Gastronómicos Sur Ltda'];
const PROVEEDORES_HOGAR = ['Importadora Muebles Plaza SpA', 'Textiles del Pacífico Ltda', 'Menaje y Cocina Andes SpA', 'Artículos del Hogar Mayorista Ltda'];
const PROVEEDORES_MINIMARKET = ['Distribuidora Costa Alimentos SpA', 'Cervecera y Bebidas Puerto Ltda', 'Abarrotes Mayoristas Mar Azul SpA', 'Snacks y Dulces Marejada Ltda'];
const PROVEEDORES_REGALOS = ['Juguetes Importados Arrayán SpA', 'Papelería y Envoltorios Sur Ltda', 'Peluches y Decoración Aurora SpA', 'Distribuidora Fiesta Chica Ltda'];
const PROVEEDORES_SERVICIOS = ['Papeles y Tintas Imprenta SpA', 'Insumos Gráficos del Sur Ltda', 'Equipos de Impresión Norte SpA'];
const CLIENTES_NOMBRES = ['Comercial Inventada SpA', 'Servicios Imaginarios Ltda', 'Juan Pérez G.', 'María Soto R.', 'Taller Ficticio SpA', 'Constructora Ejemplo Ltda', 'Inversiones Demo SpA', 'Carlos Rojas M.'];

const RECETAS: Receta[] = [
  {
    id: 'CL-01', semilla: 20262101, perfil: 'estable', region: 'Biobío', clienteDesde: '2019-04',
    medios: { efectivo: 0.38, debito: 0.44, credito: 0.12, transferencia: 0.06 }, depositoEfectivo: 0.92,
    sueldos: 0.1, arriendo: 0.035, servicios: 0.025, otros: 0.01, cuota: 0, proveedores: PROVEEDORES_ALMACEN, clientes: CLIENTES_NOMBRES,
  },
  {
    id: 'CL-02', semilla: 20262102, perfil: 'estable, con una cuota de crédito grande', region: 'Biobío', clienteDesde: '2016-08',
    medios: { efectivo: 0.14, debito: 0.28, credito: 0.18, transferencia: 0.4 }, depositoEfectivo: 0.95,
    sueldos: 0.04, arriendo: 0.02, servicios: 0.012, otros: 0.01, cuota: 0.055, proveedores: PROVEEDORES_FERRETERIA, clientes: CLIENTES_NOMBRES,
  },
  {
    id: 'CL-03', semilla: 20262103, perfil: 'sano y creciendo', region: 'Biobío', clienteDesde: '2021-11',
    medios: { efectivo: 0.3, debito: 0.52, credito: 0.14, transferencia: 0.04 }, depositoEfectivo: 0.93,
    sueldos: 0.14, arriendo: 0.05, servicios: 0.04, otros: 0.015, cuota: 0, proveedores: PROVEEDORES_PAN, clientes: CLIENTES_NOMBRES,
  },
  {
    id: 'CL-04', semilla: 20262104, perfil: 'ventas que caen', region: 'Ñuble', clienteDesde: '2022-05',
    medios: { efectivo: 0.2, debito: 0.5, credito: 0.22, transferencia: 0.08 }, depositoEfectivo: 0.93,
    sueldos: 0.18, arriendo: 0.07, servicios: 0.04, otros: 0.015, cuota: 0, proveedores: PROVEEDORES_CAFE, clientes: CLIENTES_NOMBRES,
    ventas: { mes0: 6_800_000, crecimiento: -0.03, temporada: TEMPORADA_CAFE, compras: 0.34, sistemaDesde: '2025-02', meses: 24 },
  },
  {
    id: 'CL-05', semilla: 20262105, perfil: 'egresos sobre ingresos', region: 'Metropolitana', clienteDesde: '2020-09',
    medios: { efectivo: 0.15, debito: 0.35, credito: 0.3, transferencia: 0.2 }, depositoEfectivo: 0.94,
    sueldos: 0.1, arriendo: 0.06, servicios: 0.02, otros: 0.01, cuota: 0, gastoExtra: { desde: '2026-09', fraccion: 0.3 },
    proveedores: PROVEEDORES_HOGAR, clientes: CLIENTES_NOMBRES,
    ventas: { mes0: 9_500_000, crecimiento: 0.004, temporada: TEMPORADA_NORMAL, compras: 0.58, sistemaDesde: '2025-06', meses: 24 },
  },
  {
    id: 'CL-06', semilla: 20262106, perfil: 'deposita poco efectivo', region: 'Valparaíso', clienteDesde: '2018-03',
    medios: { efectivo: 0.56, debito: 0.28, credito: 0.1, transferencia: 0.06 }, depositoEfectivo: 0.22,
    sueldos: 0.05, arriendo: 0.03, servicios: 0.02, otros: 0.01, cuota: 0, comprasPorBanco: 0.55, proveedores: PROVEEDORES_MINIMARKET, clientes: CLIENTES_NOMBRES,
    ventas: { mes0: 8_400_000, crecimiento: 0.003, temporada: TEMPORADA_NORMAL, compras: 0.56, sistemaDesde: null, meses: 24 },
  },
  {
    id: 'CL-07', semilla: 20262107, perfil: 'estacional, diciembre alto', region: 'Biobío', clienteDesde: '2020-02',
    medios: { efectivo: 0.2, debito: 0.4, credito: 0.3, transferencia: 0.1 }, depositoEfectivo: 0.93,
    sueldos: 0.07, arriendo: 0.045, servicios: 0.015, otros: 0.01, cuota: 0, proveedores: PROVEEDORES_REGALOS, clientes: CLIENTES_NOMBRES,
    ventas: { mes0: 5_600_000, crecimiento: 0.006, temporada: TEMPORADA_REGALOS, compras: 0.5, sistemaDesde: '2025-04', meses: 24 },
  },
  {
    id: 'CL-08', semilla: 20262108, perfil: 'cliente nuevo, con pocos meses', region: 'Metropolitana', clienteDesde: '2026-06',
    medios: { efectivo: 0.1, debito: 0.3, credito: 0.15, transferencia: 0.45 }, depositoEfectivo: 0.95,
    sueldos: 0.16, arriendo: 0.08, servicios: 0.03, otros: 0.02, cuota: 0, proveedores: PROVEEDORES_SERVICIOS, clientes: CLIENTES_NOMBRES,
    ventas: { mes0: 3_900_000, crecimiento: 0.05, temporada: TEMPORADA_NORMAL, compras: 0.28, sistemaDesde: '2026-06', meses: 6 },
  },
];

interface Ficha { nombre: string; razonSocial: string; rut: string; rubro: string }
const FICHAS_NUEVOS: Record<string, Ficha> = {
  'CL-04': { nombre: 'Cafetería Rincón del Sur', razonSocial: 'CAFETERIA RINCON DEL SUR SPA', rut: rutDe(77_941_120), rubro: 'Restaurante o cafetería' },
  'CL-05': { nombre: 'Hogar Bellavista', razonSocial: 'COMERCIAL HOGAR BELLAVISTA LTDA', rut: rutDe(77_942_231), rubro: 'Comercio' },
  'CL-06': { nombre: 'Minimarket Costa Verde', razonSocial: 'MINIMARKET COSTA VERDE SPA', rut: rutDe(77_943_342), rubro: 'Almacén o minimarket' },
  'CL-07': { nombre: 'Regalos La Estrella', razonSocial: 'REGALOS Y JUGUETES LA ESTRELLA SPA', rut: rutDe(77_944_453), rubro: 'Comercio' },
  'CL-08': { nombre: 'Gráfica Nuevo Sur', razonSocial: 'SERVICIOS GRAFICOS NUEVO SUR SPA', rut: rutDe(77_945_564), rubro: 'Servicios' },
};
const RUBRO_DE_PRUEBA: Record<string, string> = { almacen: 'Almacén o minimarket', panaderia: 'Panadería o pastelería', distribuidora: 'Comercio' };

/** Las ventas mes a mes de cada cliente. Los 3 de prueba usan las suyas (las mismas del SII simulado). */
function ventasDe(r: Receta, indice: number, azar: ReturnType<typeof azarCon>): VentaMes[] {
  if (indice < NEGOCIOS_DE_PRUEBA.length) {
    return NEGOCIOS_DE_PRUEBA[indice].meses.map((m) => ({
      mes: m.mes,
      bruto: m.sii.bruto,
      sistema: m.enHiGestio ? m.boleta.total + m.factura.total - m.devuelto.total : null,
      compras: m.compras.neto * 1.19 + m.compras.exento,
    }));
  }
  const v = r.ventas!;
  return ultimosMeses(ULTIMO_MES, v.meses).map((mes, i) => {
    const bruto = a10(v.mes0 * (1 + v.crecimiento) ** i * v.temporada[Number(mes.slice(5)) - 1] * azar.entre(0.96, 1.04));
    const sistema = v.sistemaDesde && mes >= v.sistemaDesde ? a10(bruto * azar.entre(0.985, 1)) : null;
    return { mes, bruto, sistema, compras: a100(bruto * v.compras * azar.entre(0.93, 1.07)) };
  });
}

/** Parte un monto en `n` pedazos que suman justo ese monto (cada uno en múltiplos de 10 y mayor que 0). */
function partir(total: number, n: number, azar: ReturnType<typeof azarCon>): number[] {
  if (total <= 0) return [];
  n = Math.max(1, Math.min(n, Math.floor(total / 10)));
  const pesos = Array.from({ length: n }, () => azar.entre(0.6, 1.4));
  const suma = pesos.reduce((a, b) => a + b, 0);
  const partes = pesos.map((p) => Math.max(10, a10((total * p) / suma)));
  const resto = total - partes.slice(0, -1).reduce((a, b) => a + b, 0);
  partes[n - 1] = resto > 0 ? resto : 10;
  // Si el último quedó forzado, se ajusta el primero para que la suma sea exacta.
  const dif = total - partes.reduce((a, b) => a + b, 0);
  partes[0] += dif;
  return partes;
}

const dosDigitos = (n: number) => String(n).padStart(2, '0');

function armarMeses(r: Receta, indice: number): MesCliente[] {
  const azar = azarCon(r.semilla);
  const ventas = ventasDe(r, indice, azar);
  const cuando = azarCon(r.semilla + 7777);
  const pasarela = indice % 2 === 0 ? 'Transbank' : 'Getnet';
  return ventas.map((v, i) => {
    // Las ventas suavizadas (5 meses): los costos fijos no saltan con cada mes.
    const ventana = ventas.slice(Math.max(0, i - 2), i + 3);
    const base = ventana.reduce((s, x) => s + x.bruto, 0) / ventana.length;
    const neto = v.bruto / 1.19;
    const comprasIva = v.compras * 0.19 / 1.19; // el IVA que ya pagaron al comprar
    const extra = r.gastoExtra && v.mes >= r.gastoExtra.desde ? a1000(base * r.gastoExtra.fraccion * azar.entre(0.95, 1.05)) : 0;

    const ing: Record<string, number> = {
      'Ventas con tarjeta': a10(v.bruto * (r.medios.debito + r.medios.credito) * 0.985),
      'Transferencias de clientes': a10(v.bruto * r.medios.transferencia * azar.entre(0.97, 1.0)),
      'Depósitos en efectivo': a10(v.bruto * r.medios.efectivo * r.depositoEfectivo * azar.entre(0.95, 1.03)),
      Otros: a10(base * 0.004 * azar.entre(0.3, 1.7)),
    };
    const eg: Record<string, number> = {
      Proveedores: a10(v.compras * (r.comprasPorBanco ?? 1)),
      Sueldos: a1000(base * r.sueldos),
      Arriendo: a1000(base * r.arriendo),
      'Impuestos (IVA y PPM)': a10(Math.max(0, neto * 0.19 - comprasIva) + neto * 0.005),
      'Cuota de crédito': r.cuota ? a1000(base * r.cuota) : 0,
      'Servicios básicos': a10(base * r.servicios * azar.entre(0.9, 1.1)),
      Otros: a10(base * r.otros * azar.entre(0.7, 1.3)) + extra,
    };

    const dia = (max = 28) => 1 + Math.floor(cuando.azar() * max);
    const f = (d: number) => `${v.mes}-${dosDigitos(Math.min(28, Math.max(1, d)))}`;
    const mov: MovimientoBanco[] = [];
    const poner = (categoria: string, monto: number, n: number, desc: (k: number, d: number) => string, signo: 1 | -1, dias?: number[]) => {
      partir(monto, n, azar).forEach((m, k) => {
        const d = dias ? dias[k % dias.length] : dia();
        mov.push({ fecha: f(d), descripcion: desc(k, d), monto: signo * m, categoria });
      });
    };
    const nombreCliente = (k: number) => r.clientes[(k + i) % r.clientes.length];
    const proveedor = (k: number) => r.proveedores[(k + i) % r.proveedores.length];

    poner('Ventas con tarjeta', ing['Ventas con tarjeta'], 4 + (i % 2), (k) => `Abono ${pasarela} ventas con tarjeta semana ${k + 1}`, 1, [7, 14, 21, 28, 28]);
    poner('Transferencias de clientes', ing['Transferencias de clientes'], 3 + (i % 3), (k) => `Transferencia recibida de ${nombreCliente(k)}`, 1);
    poner('Depósitos en efectivo', ing['Depósitos en efectivo'], 4, () => 'Depósito en efectivo caja', 1, [5, 12, 19, 26]);
    poner('Otros', ing.Otros, 1, () => 'Abono por devolución de comisión', 1);

    poner('Proveedores', eg.Proveedores, 3 + (i % 3), (k) => `Pago a proveedor ${proveedor(k)}`, -1);
    poner('Sueldos', eg.Sueldos, 1, () => `Remuneraciones ${v.mes}`, -1, [30]);
    poner('Arriendo', eg.Arriendo, 1, () => 'Pago arriendo del local', -1, [5]);
    poner('Impuestos (IVA y PPM)', eg['Impuestos (IVA y PPM)'], 2, (k) => (k === 0 ? 'Pago F29 IVA a la Tesorería' : 'Pago PPM a la Tesorería'), -1, [12, 12]);
    poner('Cuota de crédito', eg['Cuota de crédito'], 1, () => 'Cuota crédito comercial', -1, [10]);
    poner('Servicios básicos', eg['Servicios básicos'], 3, (k) => ['Pago cuenta de luz', 'Pago cuenta de agua', 'Pago internet y teléfono'][k % 3], -1, [8, 15, 20]);
    poner('Otros', eg.Otros, extra > 0 ? 2 : 1, (k) => (extra > 0 && k === 1 ? 'Compra de mercadería y equipos' : 'Gastos varios del local'), -1);

    mov.sort((a, b) => (a.fecha < b.fecha ? -1 : a.fecha > b.fecha ? 1 : a.monto < b.monto ? 1 : -1));
    // Los totales salen de los movimientos: así siempre cuadran.
    const porCategoria = { ingresos: {} as Record<string, number>, egresos: {} as Record<string, number> };
    let ingresos = 0;
    let egresos = 0;
    for (const m of mov) {
      const lado = m.monto > 0 ? porCategoria.ingresos : porCategoria.egresos;
      lado[m.categoria] = (lado[m.categoria] ?? 0) + Math.abs(m.monto);
      if (m.monto > 0) ingresos += m.monto;
      else egresos += -m.monto;
    }
    return {
      mes: v.mes,
      ingresos,
      egresos,
      neto: ingresos - egresos,
      porCategoria,
      ventasSistema: v.sistema,
      declaradoSii: v.bruto,
      efectivoDepositado: porCategoria.ingresos['Depósitos en efectivo'] ?? 0,
      movimientos: mov,
    };
  });
}
const a1000 = (x: number) => Math.round(x / 1000) * 1000;

export const CLIENTES_BANCO: ClienteBanco[] = RECETAS.map((r, i) => {
  const prueba = NEGOCIOS_DE_PRUEBA[i];
  const ficha: Ficha = prueba
    ? { nombre: prueba.nombre, razonSocial: prueba.razonSocial, rut: prueba.rut, rubro: RUBRO_DE_PRUEBA[prueba.rubro] }
    : FICHAS_NUEVOS[r.id];
  return { id: r.id, ...ficha, region: r.region, clienteDesde: r.clienteDesde, perfil: r.perfil };
});

const MESES_POR_CLIENTE = new Map<string, MesCliente[]>(RECETAS.map((r, i) => [r.id, armarMeses(r, i)]));
const EFECTIVO_SII = new Map<string, number>(RECETAS.map((r) => [r.id, r.medios.efectivo]));

/** Todos los meses del cliente, ordenados. El cliente nuevo tiene menos de 24 (parte en 2026-06). */
export function mesesDe(id: string): MesCliente[] {
  return MESES_POR_CLIENTE.get(id) ?? [];
}

/** Qué parte de lo que declara al SII se vende en efectivo (de 0 a 1), para comparar con lo que deposita. */
export function parteEfectivoSii(id: string): number {
  return EFECTIVO_SII.get(id) ?? 0;
}
