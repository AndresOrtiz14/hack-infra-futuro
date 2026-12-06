// HiGestio (el sistema de ventas del negocio): cuánto vende al mes, con qué documento y cómo le pagan.
// Es lo que no aparece en ninguna pasarela: el efectivo del mostrador.
// La API solo entrega negocios cuyo dueño dio permiso y solo totales por mes de meses cerrados: ni una venta
// suelta, ni un cliente con nombre. El dueño da el permiso generando un código en HiGestio (Configuración →
// Negocio → Conectar con Apta, desde el 06-12); los de antes siguen en FINANCIAMIENTO_NEGOCIOS de HiGestio.
//   GET  {HIGESTIO_API_URL}/financiamiento/negocios/:subdominio/ventas?meses=12
//   POST {HIGESTIO_API_URL}/financiamiento/conexiones/verificar  {subdominio, codigo}
//   header x-llave-de-financiamiento: HIGESTIO_FINANCIAMIENTO_LLAVE
import { faltan, llamar } from './base.ts';
import type { Resultado } from './base.ts';
import { ErrorHttp, pedirJson } from './http.ts';

export interface TotalesHiGestio {
  ventas: number;
  total: number;
}

export interface MesHiGestio {
  /** 'AAAA-MM', en hora de Chile. */
  mes: string;
  /** Ventas válidas (emitidas). Las anuladas van aparte. */
  ventas: number;
  /** CLP con IVA, sin restar lo devuelto. */
  total: number;
  neto: number;
  /** Notas de crédito del mes. */
  devuelto: number;
  porDocumento: Record<string, TotalesHiGestio>;
  /** Lo cobrado por medio de pago: efectivo, debito, credito, transferencia… */
  porMedio: Record<string, number>;
  /** Lo vendido a crédito (cuenta corriente del cliente). */
  aCredito: number;
  anuladas: TotalesHiGestio;
}

export interface VentasHiGestio {
  negocio: { nombre: string; rubro: string; rut: string | null };
  desde: string;
  hasta: string;
  meses: MesHiGestio[];
  promedio: { ventas: number; total: number; neto: number; devuelto: number; aCredito: number; porMedio: Record<string, number> };
  /** Parte de lo vendido que se llevó el cliente identificado que más compró, de 0 a 1. */
  concentracionTop1: number | null;
  generadoEl: string;
}

const base = () => (process.env.HIGESTIO_API_URL ?? 'https://api.higestio.com/api').replace(/\/$/, '');

/** Lo que significa cada respuesta de HiGestio, en simple. */
const MOTIVOS: Record<number, string> = {
  401: 'la llave no es la de financiamiento',
  403: 'ese negocio no ha dado permiso para compartir sus ventas',
  404: 'no hay un negocio con ese subdominio',
  503: 'la lectura para financiamiento está apagada en HiGestio',
};

export function ventasDelNegocio(subdominio: string, meses = 12): Promise<Resultado<VentasHiGestio>> {
  const sub = subdominio.trim().toLowerCase();
  return llamar<VentasHiGestio>({
    fuente: 'higestio',
    grabado: `higestio/${sub}/ventas`,
    faltan: faltan('HIGESTIO_FINANCIAMIENTO_LLAVE'),
    real: async () => {
      try {
        const { json } = await pedirJson(`${base()}/financiamiento/negocios/${encodeURIComponent(sub)}/ventas?meses=${meses}`, {
          headers: { 'x-llave-de-financiamiento': process.env.HIGESTIO_FINANCIAMIENTO_LLAVE ?? '' },
          timeoutMs: 20_000,
          quien: 'HiGestio',
        });
        if (!Array.isArray(json?.meses)) throw new Error('HiGestio: la respuesta no trae meses');
        return json as VentasHiGestio;
      } catch (e) {
        if (e instanceof ErrorHttp && MOTIVOS[e.status]) throw new ErrorHttp(`HiGestio respondió ${e.status}: ${MOTIVOS[e.status]}`, e.status);
        throw e;
      }
    },
  });
}

export type CodigoVerificado =
  | { resultado: 'calza'; negocio: VentasHiGestio['negocio'] }
  | { resultado: 'no_calza' }
  | { resultado: 'bloqueado' };

/**
 * ¿El código que escribió la persona es el que generó el dueño en HiGestio? Siempre contra la API de verdad
 * (no hay modo grabado: es lo que prueba que el negocio es suyo). HiGestio cuenta los fallos por negocio y
 * a los 8 seguidos lo cierra 15 minutos (429). Un negocio que no existe o sin código responde igual que un
 * código malo. Cualquier otra respuesta (llave mala, lectura apagada, sin red) se lanza como error.
 */
export async function verificarCodigo(subdominio: string, codigo: string): Promise<CodigoVerificado> {
  if (!process.env.HIGESTIO_FINANCIAMIENTO_LLAVE) throw new Error('faltan HIGESTIO_FINANCIAMIENTO_LLAVE');
  try {
    const { json } = await pedirJson(`${base()}/financiamiento/conexiones/verificar`, {
      method: 'POST',
      headers: { 'x-llave-de-financiamiento': process.env.HIGESTIO_FINANCIAMIENTO_LLAVE },
      body: { subdominio: subdominio.trim().toLowerCase(), codigo },
      timeoutMs: 15_000,
      quien: 'HiGestio',
    });
    if (json?.calza !== true || !json?.negocio) throw new Error('HiGestio: la verificación no trae el negocio');
    return { resultado: 'calza', negocio: json.negocio };
  } catch (e) {
    if (e instanceof ErrorHttp && e.status === 403) return { resultado: 'no_calza' };
    if (e instanceof ErrorHttp && e.status === 429) return { resultado: 'bloqueado' };
    if (e instanceof ErrorHttp && MOTIVOS[e.status]) throw new ErrorHttp(`HiGestio respondió ${e.status}: ${MOTIVOS[e.status]}`, e.status);
    throw e;
  }
}

export interface MesCruzado {
  mes: string;
  /** Lo que registró el sistema de ventas, con IVA, menos lo devuelto. */
  erp: number;
  /** Lo que se declaró al SII (boletas + facturas), con IVA. */
  sii: number;
  /** erp − sii. */
  diferencia: number;
  /** diferencia / sii, redondeado a 0,001. null si el SII dice 0. */
  proporcion: number | null;
}

/**
 * El sistema de ventas contra el SII, mes a mes. Un negocio ordenado declara casi lo mismo que vende:
 * una diferencia grande y pareja es una señal para mirar, no una condena (puede ser un mes sin usar el sistema).
 */
export function cruzarConSii(v: VentasHiGestio, sii: { mes: string; bruto: number }[], meses?: string[]): MesCruzado[] {
  const erp = new Map(v.meses.map((m) => [m.mes, m.total - m.devuelto]));
  const declarado = new Map(sii.map((s) => [s.mes, s.bruto]));
  return (meses ?? v.meses.map((m) => m.mes)).map((mes) => {
    const e = erp.get(mes) ?? 0;
    const s = declarado.get(mes) ?? 0;
    return { mes, erp: e, sii: s, diferencia: e - s, proporcion: s ? Math.round(((e - s) / s) * 1000) / 1000 : null };
  });
}

/** Lo cobrado en efectivo cada mes, alineado a `meses` (0 si ese mes no está). */
export function efectivoPorMes(v: VentasHiGestio, meses: string[]): number[] {
  const por = new Map(v.meses.map((m) => [m.mes, m.porMedio.efectivo ?? 0]));
  return meses.map((mes) => por.get(mes) ?? 0);
}
