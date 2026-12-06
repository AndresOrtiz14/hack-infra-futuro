// Qué "hace ruido" en una pyme: lo que el agente tiene que aclarar. Lo decide el código, nunca Claude.
//   1. Las dudas abiertas del modelo de riesgo de Marco (sus `faltantes`, disparadores T1 a T13).
//   2. Tres reglas nuestras que el modelo todavía no tiene: lo declarado contra el SII, una sanción de la CMF a la
//      empresa, su representante o un socio, y una inversión sin cotización.
// Si la lista sale vacía, todo calza y no hay entrevista.
import type { Declarado, ExpedienteRiesgo } from '../../senales/src/expediente.ts';
import type { EvaluacionRiesgo } from '../../senales/src/riesgo.ts';

/** Los mismos tipos de documento que lee el agente de voz (entrevista/src/pendientes.ts). */
export type TipoDocumento = 'cotizacion' | 'convenio_tesoreria' | 'respaldo_ventas' | 'escritura_sociedad' | 'otro';
export type Severidad = 'alta' | 'media' | 'baja';

export interface Ruido {
  /** `T10`, `T5-2025-12-2026-09` (del modelo) o `R-…` (regla nuestra). */
  id: string;
  origen: 'modelo' | 'regla';
  area: string;
  severidad: Severidad;
  titulo: string;
  /** Qué no calzó, con las cifras de la fuente. Lo escribe el código. */
  queNoCalza: string;
  fuente: string;
  /** Qué tiene que quedar claro al final de la conversación. */
  objetivo: string;
  /** Con qué se cierra: un documento que sube la pyme, una fuente que ya tenemos, o solo su explicación (los dos null). */
  cierraCon: { documento: TipoDocumento | null; fuente: string | null };
}

/** Desde qué diferencia entre lo declarado y el SII se pregunta (la misma del agente de voz). */
export const UMBRAL_DECLARADO_SII = 0.15;

const DOCUMENTO_POR_DISPARADOR: Record<string, TipoDocumento | null> = {
  T1: 'respaldo_ventas', T2: 'respaldo_ventas', T4: 'respaldo_ventas', T5: 'respaldo_ventas',
  T3: 'otro', T7: 'otro', T8: 'otro', T9: 'otro', T10: 'otro',
  T6: 'convenio_tesoreria', T11: null, T12: null, T13: null,
};
/** Las compuertas del modelo no vienen en `disparadores`: sin esto, el resumen decía "hay 2 cosas que aclarar: g1;". */
const NOMBRE_COMPUERTA: Record<string, string> = {
  G1: 'Quién representa a la empresa',
  G2: 'Quiénes son los socios',
  G3: 'Cuánto tiempo lleva vendiendo',
};
const ORDEN: Record<Severidad, number> = { alta: 0, media: 1, baja: 2 };
const severidad = (s: unknown): Severidad => (s === 'alta' || s === 'baja' ? s : 'media');
const millones = (n: number) => `${(n / 1e6).toFixed(1).replace('.', ',')} M`;

/** Ventas del SII con IVA, promedio de los meses del periodo del expediente (del resumen mensual de Fapro). */
export function ventasSiiPromedio(x: ExpedienteRiesgo): number | null {
  const filas = ((x.fuentes.FA.crudo as any)?.resumen_mensual?.data?.data ?? []) as { operacion: string; periodo: string; total_neto: string }[];
  const desde = x.periodo.desde.slice(0, 7).replace('-', '');
  const hasta = x.periodo.hasta.slice(0, 7).replace('-', '');
  const porMes = new Map<string, number>();
  for (const f of filas) {
    const p = String(f.periodo);
    if (f.operacion !== 'VENTA' || p < desde || p > hasta) continue;
    porMes.set(p, (porMes.get(p) ?? 0) + Number(f.total_neto));
  }
  if (!porMes.size) return null;
  return Math.round(([...porMes.values()].reduce((a, b) => a + b, 0) / porMes.size) * 1.19);
}

const normalizar = (rut?: string | null) => String(rut ?? '').replace(/[.\s-]/g, '').toUpperCase();
/** Los RUT de empresa parten en 50 millones; bajo eso es una persona natural. */
export const esPersonaNatural = (rut: string) => Number(normalizar(rut).slice(0, -1)) < 50_000_000;

export function detectarRuido(e: EvaluacionRiesgo, x: ExpedienteRiesgo, declarado: Declarado): Ruido[] {
  const ruido: Ruido[] = [];

  // 1. Las dudas del modelo: abiertas y que la pyme puede aclarar.
  // Una persona natural con giro no tiene representante legal en el SII: es ella misma. Si entra con su
  // propio RUT, la compuerta G1 del modelo no es una duda para la entrevista.
  const kyc = (x.fuentes.KYC?.crudo ?? {}) as { representante?: { rut?: string } | null };
  const entraElMismo = esPersonaNatural(x.pyme.rut) && normalizar(kyc.representante?.rut) === normalizar(x.pyme.rut);
  for (const f of e.faltantes) {
    if ((f.estado ?? 'abierta') !== 'abierta' || f.accionable === false) continue;
    if (entraElMismo && String(f.disparador ?? f.id.split('-')[0]) === 'G1') continue;
    // Un área sin datos suficientes para puntuarla (disparador "cobertura", desde el modelo 0.5.1) no es algo
    // que la pyme aclare conversando: por ejemplo, una panadería que vende solo con boleta no tiene clientes con factura.
    if (String(f.disparador ?? '') === 'cobertura') continue;
    const disparador = String(f.disparador ?? f.id.split('-')[0]);
    const d = e.disparadores.find((x) => x.id === disparador);
    const ev = (f.evidencia ?? {}) as { fuente?: string; valor?: string; referencia?: string };
    ruido.push({
      id: f.id,
      origen: 'modelo',
      area: String(f.area ?? d?.area ?? ''),
      severidad: severidad(f.severidad),
      titulo: String(d?.nombre ?? NOMBRE_COMPUERTA[disparador] ?? disparador),
      queNoCalza: [ev.valor, ev.referencia].filter(Boolean).join('. '),
      fuente: ev.fuente ?? '',
      objetivo: f.pregunta_objetivo ?? '',
      // T11, T12 y T13 no se cierran con un documento (null): antes el `?? 'otro'` les abría un espacio para subir
      // "un respaldo sobre fuente no conectada".
      cierraCon: { documento: disparador in DOCUMENTO_POR_DISPARADOR ? DOCUMENTO_POR_DISPARADOR[disparador] : 'otro', fuente: null },
    });
  }

  // 2a. Lo que declara contra el SII.
  const sii = ventasSiiPromedio(x);
  if (declarado.ventasMes && sii) {
    const diferencia = declarado.ventasMes / sii - 1;
    if (Math.abs(diferencia) > UMBRAL_DECLARADO_SII) {
      ruido.push({
        id: 'R-VENTAS-DECLARADAS',
        origen: 'regla',
        area: 'flujo_de_caja',
        severidad: 'alta',
        titulo: 'Lo que declara no calza con el SII',
        queNoCalza: `Declara ${millones(declarado.ventasMes)} al mes y el SII dice ${millones(sii)} al mes en promedio, con IVA (${diferencia > 0 ? '+' : ''}${Math.round(diferencia * 100)} %).`,
        fuente: 'DEC+FA',
        objetivo: 'explicar de dónde sale la diferencia entre lo que declara y lo que informa al SII',
        cierraCon: { documento: 'respaldo_ventas', fuente: null },
      });
    }
  }

  // 2b. Sanciones de la CMF a la empresa, su representante o un socio (el modelo las deja en el informe).
  const busquedas = ((x.fuentes.CR.crudo as any)?.busquedas ?? []) as { nombre: string; rol: string; resultados: { id: string }[] }[];
  for (const s of ((e as any).informe ?? []) as { id: string; tipo: string; rol: string; exacta: boolean; fecha: string; referencia: string }[]) {
    if (s.tipo !== 'sancion') continue;
    const quien = busquedas.find((b) => b.resultados?.some((r) => r.id === s.referencia))?.nombre ?? s.rol;
    const rol = s.rol === 'razon_social' ? 'la empresa' : s.rol === 'representante' ? 'su representante' : 'un socio';
    ruido.push({
      id: `R-SANCION-${s.referencia}`,
      origen: 'regla',
      area: 'identidad_y_socios',
      severidad: s.rol === 'socio' ? 'media' : 'alta',
      titulo: `Sanción de la CMF a ${rol}`,
      queNoCalza: `${quien} (${rol}) aparece en una sanción de la CMF del ${s.fecha}${s.exacta ? '' : ', con un nombre parecido: puede ser otra persona'}.`,
      fuente: 'CR',
      objetivo: 'saber qué relación tiene con la empresa hoy y si participa en su administración',
      cierraCon: { documento: s.rol === 'socio' ? null : 'escritura_sociedad', fuente: s.rol === 'socio' ? 'los representantes vigentes de la empresa en el SII (Fapro)' : null },
    });
  }

  // 2c. Una inversión sin cotización.
  if (declarado.destinoFondos === 'inversion' && !declarado.cotizacion) {
    ruido.push({
      id: 'R-COTIZACION',
      origen: 'regla',
      area: 'uso_de_fondos_y_capacidad_de_pago',
      severidad: 'media',
      titulo: 'Falta la cotización de la inversión',
      queNoCalza: `Pide ${millones(declarado.montoSolicitado)} para una inversión y no subió la cotización de lo que va a comprar.`,
      fuente: 'DEC',
      objetivo: 'saber qué va a comprar, a quién y por cuánto, con la cotización del proveedor',
      cierraCon: { documento: 'cotizacion', fuente: null },
    });
  }

  return ruido.sort((a, b) => ORDEN[a.severidad] - ORDEN[b.severidad]);
}
