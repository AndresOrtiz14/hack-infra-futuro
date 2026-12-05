import { EmisorFiscal } from '../datos-dte-origen';

/** Con qué se firma: el certificado del negocio, sacado de su bóveda. */
export interface FirmaDelSet {
  pfx: Buffer;
  password: string;
  /** El dueño del certificado, que casi nunca es el mismo RUT de la empresa. */
  rutTitular: string;
}

export interface EmitirSetDePruebas {
  emisor: EmisorFiscal;
  /** El día en que el negocio entró al ambiente de pruebas: va como fecha de resolución, con número 0. */
  fechaResolucion: string;
  /** El día de emisión, en Chile, `AAAA-MM-DD`. */
  dia: string;
  cafXml: string;
  primerFolio: number;
  firma: FirmaDelSet;
}

export interface ReporteDelSetDePruebas {
  emisor: EmisorFiscal;
  fechaResolucion: string;
  dia: string;
  emitidos: number[];
  anulados: number[];
  secuencia: number;
  firma: FirmaDelSet;
}

/** Lo que contesta el SII al preguntarle por un envío. `EPR` es el único final bueno. */
export interface EstadoDelSet {
  estado: string;
  glosa: string | null;
  aceptados: number | null;
  rechazados: number | null;
  reparos: number | null;
}

/**
 * EL SET DE PRUEBAS DE BOLETA, CONTRA EL SII.
 *
 * TODO va al ambiente de CERTIFICACIÓN, forzado adentro del adapter y sin mirar
 * `SII_AMBIENTE`: este puerto no sabe emitir en producción y así tiene que
 * quedarse. Y va por el canal viejo (DTEUpload), que es el que lee el revisor
 * del set.
 */
export abstract class SetDePruebasPort {
  /** Arma las cinco boletas del set, las firma y las sube. Devuelve el número de seguimiento. */
  abstract emitir(pedido: EmitirSetDePruebas): Promise<{ trackId: string }>;

  /** Pregunta cómo le fue a un envío. */
  abstract consultar(rutEmpresa: string, trackId: string, firma: FirmaDelSet): Promise<EstadoDelSet>;

  /** Manda el reporte de consumo de folios del día del set. */
  abstract enviarReporte(reporte: ReporteDelSetDePruebas): Promise<{ trackId: string }>;
}
