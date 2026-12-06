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
}

/** Cómo conseguir un documento (demo/fixtures/requisitos-credito/fuentes_documentos.json). */
export interface FuenteDocumento {
  id: string;
  documento: string;
  quien_lo_emite: string;
  como_obtenerlo: string | null;
  costo: string | null;
  vigencia: string | null;
}

/** Un documento que pide el financista y, si la guía lo tiene, cómo conseguirlo. */
export interface DocumentoConGuia {
  nombre: string;
  como: Pick<FuenteDocumento, 'id' | 'documento' | 'quien_lo_emite' | 'como_obtenerlo' | 'costo' | 'vigencia'> | null;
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

// Los financistas nombran los documentos en texto libre; la guía tiene 12. Cada regla dice qué entrada sirve.
// El F29 y el F22 vienen dentro de la carpeta tributaria. Lo que no calza (cédula, balances, flujos) queda sin guía.
const GUIA_POR_TEXTO: [RegExp, string][] = [
  [/carpeta tributaria|\bf ?29\b|\bf ?22\b|declaraci[oó]n(es)? (anual )?de (iva|renta)|pagos de iva|iniciaci[oó]n de actividades/i, 'carpeta_tributaria_creditos'],
  [/historial crediticio|informe de deudas|deudas? (en|de) la cmf/i, 'informe_deudas_cmf_empresa'],
  [/tesorer[ií]a|\btgr\b|deuda fiscal/i, 'certificado_deuda_tgr'],
  [/previred|cotizaciones/i, 'previred_cotizaciones'],
  [/dicom|equifax/i, 'dicom_equifax'],
  [/bolet[ií]n comercial/i, 'boletin_comercial_ccs'],
  [/escritura|poderes|registro de comercio|vigencia del cbr|extracto/i, 'escritura_vigencia_poderes'],
  [/patente municipal/i, 'patente_municipal'],
];

/** "Carpeta tributaria al día (secundaria)" → la entrada de la carpeta tributaria; "Cédula vigente" → null. */
export function guiaDe(nombre: string, guia: FuenteDocumento[]): DocumentoConGuia['como'] {
  const id = GUIA_POR_TEXTO.find(([re]) => re.test(nombre))?.[1];
  const g = id ? guia.find((x) => x.id === id) : undefined;
  return g ? { id: g.id, documento: g.documento, quien_lo_emite: g.quien_lo_emite, como_obtenerlo: g.como_obtenerlo, costo: g.costo, vigencia: g.vigencia } : null;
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
      /solo pymes de transporte/i.test(cuando);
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
    }
    if (/menos barreras/i.test(cuando)) {
      puntos += 1;
      porQue.push('es la vía con menos barreras en la banca');
    }
    if (p.pedido.destino === 'inversion' && /inversi[oó]n|plazo largo/i.test(cuando)) {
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
    if (r.ser_cliente === true || /^(pyme )?cliente\b/i.test(cuando.trim())) {
      puntos -= 2;
      ojo.push(`pide ser cliente de ${f.nombre}`);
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
