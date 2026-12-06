// Tipos de los JSON de demo/fixtures/requisitos-credito. null = dato desconocido (nunca inventado).

export type TipoFuente = 'oficial_navegador' | 'oficial' | 'oficial_snippet' | 'comparador' | 'prensa' | 'blog';
export interface Fuente { url: string | null; tipo: TipoFuente; fecha: string | null; nota?: string }

export type FuenteDato = 'sii_carpeta' | 'payku' | 'banco' | 'erp' | 'informe_cmf' | 'tgr' | 'previred' | 'duena';
export type AreaId = 'comportamiento_pago' | 'capacidad_pago' | 'negocio' | 'industria' | 'socios_administracion' | 'garantias_destino';

// ---------- financistas.json ----------
export type TipoFinancista =
  | 'banco' | 'banco_fogape' | 'cooperativa' | 'ifnb_corfo' | 'factoring'
  | 'crowdlending' | 'fintech' | 'sgr' | 'subsidio';
export type Segmento = 'micro' | 'pequena' | 'mediana' | 'persona_natural_con_giro';
export type Canal = 'online' | 'ejecutivo' | 'mixto';

export interface RequisitosFinancista {
  /** true = lo exige; false = no lo exige (en Sercotec Semilla: NO debe tenerlo, ver `otros`); null = desconocido */
  inicio_actividades: boolean | null;
  antiguedad_meses_min: number | null;
  antiguedad_rubro_meses_min: number | null;
  ventas_uf_min: number | null;
  ventas_uf_max: number | null;
  ventas_clp_mes_min: number | null;
  ser_cliente: boolean | null;
  sin_morosidad: string | null;
  edad_min_socios: number | null;
  otros: string[];
}

export interface Financista {
  id: string;
  nombre: string;
  tipo: TipoFinancista;
  producto: string;
  /** Lista: un producto puede servir a varios segmentos */
  segmento: Segmento[];
  requisitos: RequisitosFinancista;
  documentos: string[] | null;
  monto_uf_max: number | null;
  plazo_meses_max: number | null;
  garantias: string[] | null;
  canal: Canal | null;
  tiempo_aprobacion: string | null;
  cuando_recomendar: string;
  fuentes: Fuente[];
  verificado: boolean;
  /** Campos con valor tomado de fuente secundaria o snippet aunque el ítem esté verificado */
  campos_no_verificados: string[];
  /** Para la dueña de la pyme, en 2 a 4 frases: para quién es, cuánto y a qué plazo, qué pide y cómo se pide. */
  en_simple?: string;
  /** Tasa, comisiones o aporte publicados, con fecha. null = no publicado. */
  costo?: string | null;
  /** Conflictos entre fuentes, dudas y advertencias de la investigación (no son requisitos). */
  notas?: string[];
}

// ---------- checklist.json ----------
export type Op = '==' | '!=' | '>=' | '<=' | '>' | '<' | 'es_nulo';
export interface Condicion { campo: string; op: Op; valor?: number | boolean | string | null; preferido?: number }
export type ReglaMaquina = Condicion | { todas: ReglaMaquina[] } | { alguna: ReglaMaquina[] };

export interface ItemChecklist {
  id: string;
  orden: number;
  tipo: 'eliminatorio' | 'puntaje';
  item: string;
  regla: string;
  /** null cuando no hay umbral publicado */
  regla_maquina: ReglaMaquina | null;
  area: AreaId;
  fuente_dato: FuenteDato[];
  mensaje_si_falla: string;
  verificado: boolean;
  fuentes: string[];
}

// ---------- areas.json ----------
export interface Senal { nombre: string; calculo: string; fuente_dato: FuenteDato[] }
export interface Area {
  id: AreaId;
  nombre: string;
  /** null en garantias_destino (no es factor del B-1) */
  factor_cmf: string | null;
  /** Suma 100 entre todas las áreas. Hipótesis, no viene de norma */
  peso_sugerido: number;
  peso_es_hipotesis: boolean;
  por_que: string;
  senales: Senal[];
  fuentes: string[];
}

// ---------- preguntas_entrevista.json ----------
export interface PreguntaEntrevista {
  id: string;
  area: AreaId;
  pregunta: string;
  por_que_la_hacen: string;
  que_buscan_en_la_respuesta: string;
  repregunta_si: string;
  /** true en todas: no existe guía chilena publicada */
  es_inferencia: boolean;
}

// ---------- fuentes_documentos.json ----------
export interface FuenteDocumento {
  id: string;
  documento: string;
  quien_lo_emite: string;
  como_obtenerlo: string | null;
  costo: string | null;
  vigencia: string | null;
  contenido: string[];
  puede_pedirlo_un_tercero: string | null;
  otros_tipos?: string[];
  plazo_entrega?: string | null;
  /** Qué es y para qué lo pide el banco, en 1 o 2 frases. */
  en_simple?: string;
  /** Los pasos para conseguirlo, en orden. */
  pasos?: string[];
  notas?: string[];
  verificado: boolean;
  fuentes: Fuente[];
}
