import type { MotivoDeLaLectura } from '../factura-de-la-foto/lectura-de-la-foto';

/**
 * - `leyendo`: llegó y la IA la está leyendo.
 * - `lista`: cuadró y está para revisar.
 * - `otra_foto`: hay que sacar otra (cortada, varios documentos, no es factura).
 * - `no_se_pudo`: la foto estaba bien, pero no cuadró ni releyéndola, o falló la lectura.
 */
export type EstadoDeLaFoto = 'leyendo' | 'lista' | 'otra_foto' | 'no_se_pudo';

/** Las imágenes que manda el celular: la hoja entera y, si se pudo, sus dos mitades ampliadas. */
export interface ImagenesDeLaFoto {
  entera: Buffer;
  arriba: Buffer | null;
  abajo: Buffer | null;
}

export interface FotoDeFactura {
  id: string;
  estado: EstadoDeLaFoto;
  motivo: MotivoDeLaLectura | 'FALLO_LA_LECTURA' | null;
  recibidaEn: Date;
  /** Lo que se leyó, cuando ya está lista. */
  rutEmisor: string | null;
  razonSocialEmisor: string | null;
  folio: number | null;
  tipoDte: number | null;
  montoTotal: number | null;
}

/** Lo que se guarda cuando la lectura terminó. */
export interface LecturaTerminada {
  estado: Exclude<EstadoDeLaFoto, 'leyendo'>;
  motivo: FotoDeFactura['motivo'];
  xml: string | null;
  rutEmisor: string | null;
  razonSocialEmisor: string | null;
  folio: number | null;
  tipoDte: number | null;
  montoTotal: number | null;
  /** Qué tan lejos hubo que llegar: 1 la lectura barata, 2 releída en mitades, 3 el modelo intermedio. */
  intentos: number;
  tokensEntrada: number;
  tokensSalida: number;
}

/**
 * LAS FOTOS DE FACTURAS QUE MANDARON DESDE EL CELULAR.
 *
 * Como la bandeja de la casilla: guarda hasta que alguien revise, y "ya está
 * cargada" no se anota sino que se pregunta a las compras. Todo es del negocio
 * activo, salvo `negocioDeLaLlave`, que es lo que dice de quién es el QR.
 */
export interface ReglasParaVolverALeer {
  /** Una foto que está `leyendo` desde antes de este momento se da por trabada. */
  trabadaAntesDe: Date;
  /** Cuántas veces se puede volver a leer la misma foto. */
  maximo: number;
}

/**
 * - `vuelve`: quedó otra vez en `leyendo`.
 * - `no_existe`: no está en la bandeja de este negocio.
 * - `no_fallo`: ya se leyó bien, o lo que falta es otra foto.
 * - `leyendo`: se está leyendo ahora.
 * - `tope`: ya se releyó todas las veces que se puede.
 */
export type ResultadoDeVolverALeer = 'vuelve' | 'no_existe' | 'no_fallo' | 'leyendo' | 'tope';

export abstract class FotosDeFacturasRepository {
  /** De qué negocio es el QR. Null si la llave no existe o se cambió. */
  abstract negocioDeLaLlave(llave: string): Promise<{ negocioId: string; nombre: string } | null>;

  /** La llave del QR del negocio activo; la crea la primera vez. */
  abstract llaveDelNegocio(nueva: () => string): Promise<string>;

  /** Cambia la llave del negocio activo: el QR viejo deja de servir. */
  abstract cambiarLlave(llave: string): Promise<void>;

  abstract guardarNueva(id: string, imagenes: ImagenesDeLaFoto, cuando: Date): Promise<void>;

  abstract imagenes(id: string): Promise<ImagenesDeLaFoto | null>;

  abstract terminarLectura(id: string, lectura: LecturaTerminada, cuando: Date): Promise<void>;

  /**
   * Para volver a leer: queda otra vez en `leyendo`, SOLO si la lectura falló
   * (`no_se_pudo`) o se trabó (`leyendo` desde antes de `trabadaAntesDe`), y
   * si todavía no se releyó `maximo` veces. Lo decide una sola sentencia, para
   * que diez pedidos a la vez no pasen los diez.
   */
  abstract volverALeer(id: string, reglas: ReglasParaVolverALeer): Promise<ResultadoDeVolverALeer>;

  /** Cuántas llegaron desde ese momento: para el tope del día. */
  abstract llegadasDesde(desde: Date): Promise<number>;

  /** Las que faltan revisar, lo más nuevo primero. Las ya cargadas como compra no salen. */
  abstract porRevisar(tope: number): Promise<FotoDeFactura[]>;

  /** El XML armado con lo que se leyó, cuando está lista. */
  abstract xml(id: string): Promise<string | null>;

  abstract descartar(id: string, cuando: Date): Promise<boolean>;
}
