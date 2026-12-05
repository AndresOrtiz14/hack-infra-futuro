import { FoliosDeLaCajaRepository } from '../../domain/repositories/folios-de-la-caja.repository';

export interface BloqueDeFoliosDeLaCaja {
  reservaId: string;
  tipoDte: number;
  cafId: string;
  desde: number;
  hasta: number;
  creadaEn: Date;
  /** Día chileno (AAAA-MM-DD) desde el que estos folios ya no sirven. */
  venceEl: string;
  /** Los que ya quedaron en una venta subida al servidor. */
  usados: number[];
  /**
   * Los que se anularon porque la caja se dio por perdida: ya no valen, y la
   * caja no los puede imprimir aunque no los haya usado.
   */
  anulados: number[];
  /** Los del bloque que todavía no llegaron en ninguna venta ni se anularon. */
  quedan: number;
}

/**
 * LOS FOLIOS QUE TIENE APARTADOS UNA CAJA, y cuáles ya usó, para que la caja
 * sepa cuántos le quedan y pida más antes de quedarse sin.
 *
 * "Usado" es lo que el servidor ya recibió: una venta hecha sin internet que
 * todavía no subió aparece como libre acá, y la caja lo sabe mejor que nadie.
 */
export class VerFoliosDeLaCajaUseCase {
  constructor(private readonly folios: FoliosDeLaCajaRepository) {}

  async execute(dispositivoId: string): Promise<BloqueDeFoliosDeLaCaja[]> {
    const reservas = await this.folios.delDispositivo(dispositivoId);
    return reservas.map((r) => ({
      reservaId: r.reservaId,
      tipoDte: r.tipoDte,
      cafId: r.cafId,
      desde: r.desde,
      hasta: r.hasta,
      creadaEn: r.creadaEn,
      venceEl: r.venceEl,
      usados: r.usados,
      anulados: r.anulados,
      quedan: r.hasta - r.desde + 1 - r.usados.length - r.anulados.length,
    }));
  }
}
