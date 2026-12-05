/** Hasta cuánto pesa la foto que se guarda: comprimida en el celular queda en ~200 KB. */
export const FOTO_DE_VOUCHER_MAX_BYTES = 500 * 1024;

/**
 * Puerto de la foto del voucher de Transbank de un cierre (C3). La
 * implementación la cifra en reposo y la descifra al leer; acá solo viajan
 * bytes en claro. Una foto por cierre: subir otra reemplaza la anterior.
 */
export abstract class FotoDeVoucherPort {
  abstract guardar(cierreId: string, jpeg: Buffer): Promise<void>;
  /** Los bytes en claro del JPEG, o null si el cierre no tiene foto. */
  abstract obtener(cierreId: string): Promise<Buffer | null>;
  abstract tieneFoto(cierreId: string): Promise<boolean>;
}
