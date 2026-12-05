import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CierreCajaRepository } from '../../domain/repositories/cierre-caja.repository';
import {
  CierreCajaNoEncontradoException,
  FotoDeVoucherDemasiadoGrandeException,
  FotoDeVoucherNoEsJpegException,
  FotoDeVoucherYaGuardadaException,
} from '../../tesoreria.exceptions';
import { FOTO_DE_VOUCHER_MAX_BYTES, FotoDeVoucherPort } from '../ports/foto-de-voucher.port';

/** Los tres primeros bytes de todo JPEG (SOI + primer marcador). */
function esJpeg(bytes: Buffer): boolean {
  return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
}

/**
 * GUARDA LA FOTO DEL VOUCHER de un cierre (C3-RF1). Opcional siempre (C3-RN1):
 * el cierre ya está hecho cuando llega la foto; si no llega, no pasa nada.
 * Se acepta sobre un cierre abierto o cerrado (el cajero puede sacarla antes
 * de confirmar, o la pantalla la sube justo después de cerrar). Con el turno
 * abierto, subir otra reemplaza la anterior; con el cierre ya cerrado, solo
 * entra la primera (#77 de la lista del 29-11): la foto es la prueba de lo
 * que marcó la máquina ese día y no se cambia después.
 */
export class GuardarFotoDeVoucherUseCase {
  constructor(
    private readonly cierres: CierreCajaRepository,
    private readonly fotos: FotoDeVoucherPort,
  ) {}

  async execute(input: { cierreId: string; foto: Buffer }): Promise<{ bytes: number }> {
    const cierre = await this.cierres.buscarPorId(UniqueEntityId.desde(input.cierreId));
    if (cierre == null) {
      throw new CierreCajaNoEncontradoException(input.cierreId);
    }
    if (input.foto.length > FOTO_DE_VOUCHER_MAX_BYTES) {
      throw new FotoDeVoucherDemasiadoGrandeException(input.foto.length, FOTO_DE_VOUCHER_MAX_BYTES);
    }
    if (!esJpeg(input.foto)) {
      throw new FotoDeVoucherNoEsJpegException();
    }
    if (!cierre.estado.esAbierto() && (await this.fotos.tieneFoto(input.cierreId))) {
      throw new FotoDeVoucherYaGuardadaException();
    }
    await this.fotos.guardar(input.cierreId, input.foto);
    return { bytes: input.foto.length };
  }
}

/** La foto en claro para el detalle, o null si no hay (el controller responde 404). */
export class ObtenerFotoDeVoucherUseCase {
  constructor(private readonly fotos: FotoDeVoucherPort) {}

  async execute(cierreId: string): Promise<Buffer | null> {
    return this.fotos.obtener(cierreId);
  }
}
