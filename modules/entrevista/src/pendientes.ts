// Lo que le falta subir a la pyme. Cuando una duda queda abierta o solo explicada, el servidor anota en la
// cuenta de la pyme qué documento la cerraría; el agente también puede pedir uno que la pyme mencione.
// Qué documento cierra cada duda lo decide este código, no el modelo.
import { randomUUID } from 'node:crypto';
import type { CasoPyme } from './caso-demo.ts';
import type { Duda, IdDuda } from './dudas.ts';
import { mesNombre } from './texto.ts';

export type TipoDocumento = 'cotizacion' | 'convenio_tesoreria' | 'respaldo_ventas' | 'escritura_sociedad' | 'otro';

/**
 * por_subir → la pyme todavía no sube nada
 * analizando → subió el archivo y se está leyendo
 * revisado   → se leyó y calza (si cerraba una duda, la duda queda validada)
 * no_calza   → se leyó y no sirve para lo que se pidió (se dice por qué)
 * por_revisar → se subió pero no se pudo leer solo: lo revisa una persona
 */
export type EstadoPendiente = 'por_subir' | 'analizando' | 'revisado' | 'no_calza' | 'por_revisar';

export interface DocumentoSubido {
  nombre: string;
  tipoMime: string;
  bytes: number;
  sha256: string;
  subido: string;
}

export interface Pendiente {
  id: string;
  /** La duda que cierra, o null si lo pidió el agente aparte. */
  duda: IdDuda | null;
  tipo: TipoDocumento;
  titulo: string;
  paraQue: string;
  /** Si es obligatorio para cerrar una duda abierta, o un respaldo opcional para una explicada. */
  obligatorio: boolean;
  pedidoPor: 'sistema' | 'agente';
  estado: EstadoPendiente;
  creado: string;
  actualizado: string;
  documento: DocumentoSubido | null;
  /** Lo que se leyó del documento (ver analisis.ts). */
  analisis: unknown | null;
  /** Por qué calza o no, en una frase. */
  revision: string | null;
}

export const TIPOS: Record<TipoDocumento, string> = {
  cotizacion: 'cotización',
  convenio_tesoreria: 'convenio o certificado de la Tesorería',
  respaldo_ventas: 'cartola del banco o libro de ventas',
  escritura_sociedad: 'escritura o estatutos de la sociedad',
  otro: 'documento',
};

const mesLargo = (m: string) => `${mesNombre(m)} de ${m.slice(0, 4)}`;

/** Para la pyme, la duda se nombra por su título: el id (T10, R-COTIZACION) es para el banco y el trace. */
const cierraLa = (duda: Pick<Duda, 'titulo'>) => `Cierra la duda «${duda.titulo.charAt(0).toLowerCase()}${duda.titulo.slice(1)}».`;

/** "Cotización de capital de trabajo"; si la pyme no dijo para qué es la plata (caso-real.ts deja 'su negocio'), se le habla de tú. */
const tituloCotizacion = (caso: CasoPyme) =>
  !caso.pedido.para || caso.pedido.para === 'su negocio' ? 'Cotización de lo que vas a comprar' : `Cotización de ${caso.pedido.para}`;

/** Lo que pide subir una duda del analista: el documento lo decide su código (`cierraCon`), aquí solo se nombra. */
function documentoDelGuion(duda: Duda, tipo: TipoDocumento, caso: CasoPyme): Pick<Pendiente, 'tipo' | 'titulo' | 'paraQue'> {
  const cierra = cierraLa(duda);
  switch (tipo) {
    case 'cotizacion':
      return { tipo, titulo: tituloCotizacion(caso), paraQue: `Muestra en qué vas a usar la plata. ${cierra}` };
    case 'convenio_tesoreria':
      return { tipo, titulo: 'Convenio de pago con la Tesorería', paraQue: `Muestra que la deuda con la Tesorería está en un convenio de pago. ${cierra}` };
    case 'escritura_sociedad':
      return { tipo, titulo: 'Escritura o estatutos de la sociedad', paraQue: `Muestra quién administra la empresa y con qué poderes. ${cierra}` };
    case 'respaldo_ventas': {
      const meses = [...(duda.guion?.meses ?? [])].sort();
      const cuando = !meses.length
        ? 'los últimos 3 meses'
        : meses.length <= 3
          ? meses.map(mesLargo).join(meses.length === 2 ? ' y ' : ', ').replace(/, ([^,]+)$/, ' y $1')
          : `${mesLargo(meses[0])} a ${mesLargo(meses[meses.length - 1])}`;
      return { tipo, titulo: `Cartola del banco o libro de ventas de ${cuando}`, paraQue: `Respalda tus ventas de esos meses. ${cierra}` };
    }
    case 'otro':
      return /^T10(\b|-)/.test(duda.id)
        ? { tipo, titulo: 'Un respaldo de cómo vas a pagar la cuota', paraQue: `Por ejemplo, pedidos o contratos nuevos que te deje la inversión. ${cierra}` }
        : { tipo, titulo: `Un respaldo sobre ${duda.titulo.charAt(0).toLowerCase()}${duda.titulo.slice(1)}`, paraQue: `Respalda lo que explicaste. ${cierra}` };
  }
}

/** El documento que cierra cada duda, o null si se cierra con una fuente o con la explicación (sin documento). */
export function documentoParaDuda(duda: Duda, caso: CasoPyme): Pick<Pendiente, 'tipo' | 'titulo' | 'paraQue'> | null {
  if (duda.guion) return duda.guion.cierraCon.documento ? documentoDelGuion(duda, duda.guion.cierraCon.documento, caso) : null;
  switch (duda.tema) {
    case 'modelo':
      return null;
    case 'uso_de_la_plata':
      return { tipo: 'cotizacion', titulo: tituloCotizacion(caso), paraQue: `Muestra en qué vas a usar la plata. ${cierraLa(duda)}` };
    case 'deuda_tesoreria':
      return {
        tipo: 'convenio_tesoreria',
        titulo: 'Convenio de pago con la Tesorería',
        paraQue: `Muestra que la deuda con la Tesorería está en un convenio de pago. ${cierraLa(duda)}`,
      };
    case 'ventas':
      return {
        tipo: 'respaldo_ventas',
        titulo: 'Cartola del banco o libro de ventas de los últimos 3 meses',
        paraQue: `Respalda lo que vendes al mes. ${cierraLa(duda)}`,
      };
    case 'socio_con_sancion':
      return {
        tipo: 'escritura_sociedad',
        titulo: 'Escritura o estatutos de la sociedad',
        paraQue: `Muestra quién administra la empresa y con qué poderes. ${cierraLa(duda)}`,
      };
  }
}

function nuevo(p: Omit<Pendiente, 'id' | 'estado' | 'creado' | 'actualizado' | 'documento' | 'analisis' | 'revision'>): Pendiente {
  const ahora = new Date().toISOString();
  return { ...p, id: `p_${randomUUID().slice(0, 8)}`, estado: 'por_subir', creado: ahora, actualizado: ahora, documento: null, analisis: null, revision: null };
}

/**
 * Deja marcado en la cuenta lo que cierra la duda, si quedó abierta (obligatorio) o explicada (respaldo opcional).
 * Si ya estaba marcado, no lo repite. Devuelve el pendiente, o null si la duda quedó validada o no se cierra con un
 * documento (por ejemplo, la sanción de un socio se revisa con los representantes del SII).
 */
export function marcarPendienteDeDuda(pendientes: Pendiente[], duda: Duda, caso: CasoPyme): Pendiente | null {
  if (duda.estado === 'validada') return null;
  const ya = pendientes.find((p) => p.duda === duda.id && p.pedidoPor === 'sistema');
  if (ya) {
    ya.obligatorio = duda.estado === 'abierta';
    return ya;
  }
  const doc = documentoParaDuda(duda, caso);
  if (!doc) return null;
  const p = nuevo({ duda: duda.id, ...doc, obligatorio: duda.estado === 'abierta', pedidoPor: 'sistema' });
  pendientes.push(p);
  return p;
}

/** Un documento que pidió el agente porque la pyme lo mencionó (un contrato, una factura grande, etc.). */
export function pedirDocumento(pendientes: Pendiente[], que: string, paraQue: string, duda: IdDuda | null): Pendiente {
  const titulo = que.trim().replace(/\.$/, '');
  const ya = pendientes.find((p) => p.titulo.toLowerCase() === titulo.toLowerCase());
  if (ya) return ya;
  const p = nuevo({ duda, tipo: 'otro', titulo: titulo.charAt(0).toUpperCase() + titulo.slice(1), paraQue: paraQue.trim(), obligatorio: false, pedidoPor: 'agente' });
  pendientes.push(p);
  return p;
}

/** La frase que dice el agente cuando queda algo marcado. */
export const fraseMarcado = (p: Pendiente) =>
  p.obligatorio
    ? `Te lo dejé marcado en tu cuenta para que lo subas: ${p.titulo}.`
    : `Si tienes un respaldo, te lo dejé marcado en tu cuenta para subirlo: ${p.titulo}.`;
