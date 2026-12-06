// "¿En qué banco o financista tengo más chance?" Filtra y ordena los 24 financistas de
// demo/fixtures/requisitos-credito/financistas.json con los requisitos públicos de cada uno.
// Es una guía: ningún financista aprobó nada. La lista no depende de quién le paga a Apta.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import type { DatosJuntados } from '../../senales/src/index.ts';
import type { CasoPyme, Pedido } from './caso-demo.ts';

export interface Financista {
  id: string;
  nombre: string;
  tipo: string;
  producto: string;
  segmento: string[];
  requisitos: {
    inicio_actividades: boolean | null;
    antiguedad_meses_min: number | null;
    ventas_uf_min: number | null;
    ventas_uf_max: number | null;
    ventas_clp_mes_min: number | null;
    ser_cliente: boolean | null;
    antiguedad_rubro_meses_min: number | null;
    sin_morosidad: string | null;
    edad_min_socios: number | null;
    otros: string[];
  };
  documentos: string[] | null;
  monto_uf_max: number | null;
  plazo_meses_max: number | null;
  garantias: string[] | null;
  canal: string | null;
  tiempo_aprobacion: string | null;
  cuando_recomendar: string;
  fuentes: { url: string | null; tipo: string; fecha: string | null; nota?: string }[];
  verificado: boolean;
  /** Campos tomados de una fuente secundaria aunque el financista esté verificado. */
  campos_no_verificados: string[];
  /** Para la dueña, en 2 a 4 frases (investigación del 06-12). */
  en_simple?: string;
  /** Tasa, comisiones o aporte publicados, con fecha. */
  costo?: string | null;
  /** Conflictos entre fuentes y advertencias: no son requisitos. */
  notas?: string[];
}

/** Cómo conseguir un documento (demo/fixtures/requisitos-credito/fuentes_documentos.json). */
export interface FuenteDocumento {
  id: string;
  documento: string;
  quien_lo_emite: string;
  como_obtenerlo: string | null;
  costo: string | null;
  vigencia: string | null;
  plazo_entrega?: string | null;
  /** Qué es y para qué lo pide el banco. */
  en_simple?: string;
  /** Los pasos para conseguirlo, en orden. */
  pasos?: string[];
}

/** Un documento que pide el financista y, si la guía lo tiene, cómo conseguirlo. */
export interface DocumentoConGuia {
  nombre: string;
  como:
    | (Pick<FuenteDocumento, 'id' | 'documento' | 'quien_lo_emite' | 'como_obtenerlo' | 'costo' | 'vigencia'> & {
        plazo_entrega: string | null;
        en_simple: string | null;
        pasos: string[];
      })
    | null;
}

/** La ficha completa del financista, para la orientación pagada. `null` = no se encontró el dato (no se inventa). */
export interface Ficha {
  requisitos: Financista['requisitos'];
  documentos: DocumentoConGuia[] | null;
  monto_uf_max: number | null;
  plazo_meses_max: number | null;
  garantias: string[] | null;
  tiempo_aprobacion: string | null;
  canal: string | null;
  fuentes: { url: string | null; tipo: string }[];
  verificado: boolean;
  campos_no_verificados: string[];
  /** Para la dueña, en simple. null si la investigación no lo trae. */
  en_simple: string | null;
  costo: string | null;
  /** Advertencias de la investigación: mostrarlas como "por confirmar", no como requisitos. */
  notas: string[];
}

export interface PerfilParaFinancistas {
  /** Ventas netas de 12 meses en UF (checklist `ventas_uf_anual`). */
  ventasUfAnual: number | null;
  ventasMesClp: number | null;
  antiguedadMeses: number | null;
  inicioActividades: boolean | null;
  tieneBienRaiz: boolean | null;
  pedido: Pedido;
  valorUf: number;
}

export interface Opcion {
  id: string;
  nombre: string;
  producto: string;
  /** Cómo se dice: "Crédito con garantía FOGAPE de BancoEstado". */
  corto: string;
  tipo: string;
  puntos: number;
  porQue: string[];
  ojo: string[];
  documentos: string[];
  canal: string | null;
}

const sinParentesis = (t: string) => t.replace(/\s*\([^)]*\)/g, '').trim();

/** "Crédito Comercio (almaceneros…)" de "BancoEstado Microempresas" → "Crédito Comercio de BancoEstado Microempresas". */
export function nombreCorto(f: Pick<Financista, 'producto' | 'nombre'>): string {
  const nombre = sinParentesis(f.nombre);
  const primera = nombre.split(' ')[0];
  const comun = nombre.split(' ').length > 3 && primera !== primera.toUpperCase() && !/[A-Z].*[A-Z]/.test(primera);
  return `${sinParentesis(f.producto)} de ${comun ? nombre.charAt(0).toLowerCase() + nombre.slice(1) : nombre}`;
}

export function cargarFinancistas(): Financista[] {
  const ruta = process.env.FINANCISTAS_JSON ?? fileURLToPath(new URL('../datos/financistas.json', import.meta.url));
  return JSON.parse(readFileSync(ruta, 'utf8')) as Financista[];
}

export function cargarGuiaDocumentos(): FuenteDocumento[] {
  const ruta = process.env.FUENTES_DOCUMENTOS_JSON ?? fileURLToPath(new URL('../datos/fuentes_documentos.json', import.meta.url));
  return JSON.parse(readFileSync(ruta, 'utf8')) as FuenteDocumento[];
}

// Los financistas nombran los documentos en texto libre; la guía tiene un id por documento. Cada regla dice qué
// entrada sirve, de la más precisa a la más general (si la guía no trae la primera, sirve la siguiente). Van en
// orden: gana la primera regla que calza. Lo que no calza (garantías, "otros según rubro") queda sin guía.
const GUIA_POR_TEXTO: [RegExp, string[]][] = [
  [/carpeta tributaria/i, ['carpeta_tributaria_creditos']],
  [/declaraciones de impuestos/i, ['carpeta_tributaria_creditos']],
  [/renta\b.*\bsocios/i, ['renta_socios', 'carpeta_tributaria_creditos']],
  [/\bf ?29\b|formulario 29|declaraci[oó]n(es)? de iva|pagos? de iva/i, ['f29', 'carpeta_tributaria_creditos']],
  [/\bf ?22\b|formulario 22|declaraci[oó]n(es)? (anuales? )?de (impuesto a la )?renta|impuesto a la renta/i, ['f22', 'carpeta_tributaria_creditos']],
  [/iniciaci[oó]n de actividades|inicio de actividades/i, ['iniciacion_actividades', 'carpeta_tributaria_creditos']],
  [/historial crediticio|informe de deudas|deudas? (en|de) la cmf/i, ['informe_deudas_cmf_empresa']],
  [/tesorer[ií]a|\btgr\b|deuda fiscal/i, ['certificado_deuda_tgr']],
  [/previred|cotizaciones/i, ['previred_cotizaciones']],
  [/dicom|equifax/i, ['dicom_equifax']],
  [/bolet[ií]n comercial|antecedentes comerciales/i, ['boletin_comercial_ccs']],
  [/sociedad en un d[ií]a|empresa en un d[ií]a|registro de empresas/i, ['certificados_registro_empresas', 'escritura_vigencia_poderes']],
  [/escritura/i, ['escritura_constitucion', 'escritura_vigencia_poderes']],
  [/registro de comercio|inscripci[oó]n del extracto/i, ['inscripcion_registro_comercio', 'escritura_vigencia_poderes']],
  [/diario oficial/i, ['publicacion_extracto_diario_oficial', 'escritura_vigencia_poderes']],
  [/\bpoder(es)?\b/i, ['certificado_vigencia_poderes', 'escritura_vigencia_poderes']],
  [/vigencia/i, ['certificado_vigencia_sociedad', 'escritura_vigencia_poderes']],
  [/patente municipal/i, ['patente_municipal']],
  [/c[eé]dula/i, ['cedula_identidad']],
  [/comprobante de domicilio|boletas? de servicios/i, ['comprobante_domicilio']],
  [/\brut de la empresa|e-?rut\b/i, ['e_rut']],
  [/deudas? vigentes?|cr[eé]ditos que ya tienes/i, ['detalle_deudas_vigentes']],
  [/flujo/i, ['flujo_caja_proyectado']],
  [/balance|estado de resultados|estados contables|estado de situaci[oó]n/i, ['balance_estado_resultados']],
  [/[oó]rdenes de compra|orden de compra|presupuesto|cotizaci[oó]n/i, ['presupuesto_o_cotizacion']],
];

/** "Carpeta tributaria al día (secundaria)" → la entrada de la carpeta tributaria; "Garantías: activos…" → null. */
export function guiaDe(nombre: string, guia: FuenteDocumento[]): DocumentoConGuia['como'] {
  const ids = GUIA_POR_TEXTO.find(([re]) => re.test(nombre))?.[1] ?? [];
  const g = ids.map((id) => guia.find((x) => x.id === id)).find((x) => x !== undefined);
  return g
    ? {
        id: g.id,
        documento: g.documento,
        quien_lo_emite: g.quien_lo_emite,
        como_obtenerlo: g.como_obtenerlo,
        costo: g.costo,
        vigencia: g.vigencia,
        plazo_entrega: g.plazo_entrega ?? null,
        en_simple: g.en_simple ?? null,
        pasos: g.pasos ?? [],
      }
    : null;
}

export function fichaDe(f: Financista, guia: FuenteDocumento[]): Ficha {
  return {
    requisitos: f.requisitos,
    documentos: f.documentos ? f.documentos.map((nombre) => ({ nombre, como: guiaDe(nombre, guia) })) : null,
    monto_uf_max: f.monto_uf_max,
    plazo_meses_max: f.plazo_meses_max,
    garantias: f.garantias ?? null,
    tiempo_aprobacion: f.tiempo_aprobacion ?? null,
    canal: f.canal,
    fuentes: (f.fuentes ?? []).map(({ url, tipo }) => ({ url, tipo })),
    verificado: f.verificado,
    campos_no_verificados: f.campos_no_verificados ?? [],
    en_simple: f.en_simple ?? null,
    costo: f.costo ?? null,
    notas: f.notas ?? [],
  };
}

/** Tamaño por ventas anuales (Ley 20.416): micro hasta UF 2.400, pequeña hasta 25.000, mediana hasta 100.000. */
export function segmentoDe(ventasUf: number | null): 'micro' | 'pequena' | 'mediana' | 'grande' | null {
  if (ventasUf === null) return null;
  if (ventasUf <= 2_400) return 'micro';
  if (ventasUf <= 25_000) return 'pequena';
  if (ventasUf <= 100_000) return 'mediana';
  return 'grande';
}

const NOMBRE_SEGMENTO = { micro: 'microempresa', pequena: 'pequeña empresa', mediana: 'mediana empresa', grande: 'empresa grande' };

export function ordenarFinancistas(lista: Financista[], p: PerfilParaFinancistas): { segmento: string | null; opciones: Opcion[]; descartados: number } {
  const seg = segmentoDe(p.ventasUfAnual);
  const montoUf = p.pedido.monto / p.valorUf;
  const opciones: Opcion[] = [];
  let descartados = 0;

  for (const f of lista) {
    const r = f.requisitos;
    const cuando = f.cuando_recomendar;
    // Fuera: no es crédito, o la pyme no cumple un requisito duro publicado.
    const fuera =
      f.tipo === 'subsidio' ||
      (seg !== null && !f.segmento.includes(seg)) ||
      (r.inicio_actividades === true && p.inicioActividades === false) ||
      (r.antiguedad_meses_min !== null && p.antiguedadMeses !== null && p.antiguedadMeses < r.antiguedad_meses_min) ||
      (r.ventas_uf_min !== null && p.ventasUfAnual !== null && p.ventasUfAnual < r.ventas_uf_min) ||
      (r.ventas_uf_max !== null && p.ventasUfAnual !== null && p.ventasUfAnual > r.ventas_uf_max) ||
      (r.ventas_clp_mes_min !== null && p.ventasMesClp !== null && p.ventasMesClp < r.ventas_clp_mes_min) ||
      (f.monto_uf_max !== null && montoUf > f.monto_uf_max) ||
      (f.plazo_meses_max !== null && p.pedido.plazoMeses > f.plazo_meses_max) ||
      /solo pymes de transporte/i.test(cuando) ||
      /no sirve para (financiar )?el negocio/i.test(cuando);
    if (fuera) {
      descartados++;
      continue;
    }

    let puntos = 0;
    const porQue: string[] = [];
    const ojo: string[] = [];
    if (['banco', 'banco_fogape', 'cooperativa', 'ifnb_corfo'].includes(f.tipo)) puntos += 1;
    if (f.tipo === 'banco_fogape' && p.tieneBienRaiz === false) {
      puntos += 2;
      porQue.push(`trae garantía del Estado (${/fogain/i.test(f.id) ? 'CORFO' : 'FOGAPE'}), útil porque no tienes una propiedad para dar en garantía`);
    } else if (p.tieneBienRaiz === false && /garant[ií]as? del Estado|garant[ií]a CORFO/i.test(cuando)) {
      puntos += 1;
      porQue.push('puede ir con garantía del Estado, útil porque no tienes una propiedad para dar en garantía');
    }
    const menos = /menos (barreras|papeles)/i.exec(cuando);
    if (menos) {
      puntos += 1;
      porQue.push(`es la vía bancaria con menos ${menos[1].toLowerCase()}`);
    }
    if (p.pedido.destino === 'inversion' && [cuando, ...r.otros].some((t) => /inversi[oó]n|plazo largo/i.test(t))) {
      puntos += 2;
      porQue.push('financia inversión a plazo largo, como una máquina');
    }
    if (seg && new RegExp(`\\b${seg === 'pequena' ? 'pequeña' : seg}\\b`, 'i').test(cuando)) {
      puntos += 1;
      porQue.push(`está pensado para ${NOMBRE_SEGMENTO[seg]}`);
    }
    if (p.pedido.destino === 'inversion' && f.tipo === 'factoring') {
      puntos -= 3;
      ojo.push('adelanta facturas: sirve para capital de trabajo, no para comprar una máquina');
    }
    if (f.tipo === 'sgr') {
      puntos -= 3;
      ojo.push('sirve para garantías de licitaciones, no para un crédito');
    }
    if (r.ser_cliente === true || /\b(ya es|ya son|ya como|ser) cliente\b|^(pyme )?cliente\b/i.test(cuando.trim())) {
      // Abrir una cuenta es un trámite; ser cliente antiguo, no.
      const abrir = [cuando, ...r.otros].some((t) => /(tener o abrir|puede abrir|puede tener) (la )?cuenta/i.test(t));
      puntos -= abrir ? 1 : 2;
      ojo.push(abrir ? `pide tener o abrir una cuenta en ${f.nombre}` : `pide ser cliente de ${f.nombre}`);
    }
    if (/informal/i.test(cuando) && p.inicioActividades) {
      puntos -= 2;
      ojo.push('está hecho para negocios informales');
    }
    if (/defontana/i.test(cuando)) puntos -= 2;
    if (/cuando FOGAPE no aplica/i.test(cuando)) {
      // Es el plan B: si calza con FOGAPE, va primero FOGAPE.
      puntos -= 3;
      ojo.push('se usa cuando FOGAPE no aplica');
    }
    if (f.verificado) puntos += 1;
    if (r.antiguedad_meses_min !== null && p.antiguedadMeses !== null) porQue.push(`pide ${r.antiguedad_meses_min} meses de antigüedad y tú llevas ${p.antiguedadMeses}`);

    opciones.push({
      id: f.id,
      nombre: f.nombre,
      producto: f.producto,
      corto: nombreCorto(f),
      tipo: f.tipo,
      puntos,
      porQue,
      ojo,
      documentos: (f.documentos ?? []).slice(0, 4),
      canal: f.canal,
    });
  }

  opciones.sort((a, b) => b.puntos - a.puntos || a.id.localeCompare(b.id));
  return { segmento: seg ? NOMBRE_SEGMENTO[seg] : null, opciones, descartados };
}

/** El perfil para ordenar financistas, desde los datos juntados y el pedido. */
export function perfilFinancistas(d: DatosJuntados, caso: CasoPyme): PerfilParaFinancistas {
  return {
    ventasUfAnual: typeof d.hechos.ventas_uf_anual === 'number' ? d.hechos.ventas_uf_anual : null,
    ventasMesClp: d.cruce.promedio.sii || null,
    antiguedadMeses: d.perfil.antiguedadMeses,
    inicioActividades: typeof d.hechos.inicio_actividades === 'boolean' ? d.hechos.inicio_actividades : null,
    tieneBienRaiz: typeof d.hechos.tiene_bien_raiz === 'boolean' ? d.hechos.tiene_bien_raiz : null,
    pedido: caso.pedido,
    valorUf: caso.valorUf,
  };
}
