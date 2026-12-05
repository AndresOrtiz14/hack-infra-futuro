import type { LecturaDeLaFoto } from '../../domain/factura-de-la-foto/lectura-de-la-foto';

/**
 * - `rapida`: la hoja entera con el modelo más barato.
 * - `ampliada`: el mismo modelo con las dos mitades ampliadas, para la letra chica.
 * - `fina`: el modelo intermedio, solo como último recurso.
 */
export type ModoDeLectura = 'rapida' | 'ampliada' | 'fina';

export interface LoQueLeyo {
  lectura: LecturaDeLaFoto;
  tokensEntrada: number;
  tokensSalida: number;
}

/** Quien lee la foto. Hoy es Claude por la API; la aplicación no lo sabe. */
export abstract class LectorDeFotosPort {
  /** Si está encendido (hay llave). Sin él, las fotos no se reciben. */
  abstract encendido(): boolean;

  abstract leer(imagenes: Buffer[], modo: ModoDeLectura): Promise<LoQueLeyo>;
}
