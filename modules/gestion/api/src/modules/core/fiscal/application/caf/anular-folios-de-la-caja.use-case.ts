import { diaChileno } from '@shared/domain/dia-chileno';
import { ClaveDeAdminPort } from '../../domain/ports/clave-de-admin.port';
import { FoliosDeLaCajaRepository } from '../../domain/repositories/folios-de-la-caja.repository';
import {
  CajaInstaladaNoEncontradaException,
  ClaveDeAdminIncorrectaException,
  MotivoDeAnulacionInvalidoException,
} from '../../fiscal.exceptions';
import { enRangos, RangoDeFolios } from './ver-cajas-instaladas.use-case';

/** El motivo que queda en el registro si la persona no escribe otro. */
export const MOTIVO_CAJA_PERDIDA = 'Apartado por una caja y no usado';
/** Lo que cabe en `fiscal_folios_anulados.motivo`. */
export const MAXIMO_DEL_MOTIVO = 200;

export interface AnularFoliosDeLaCajaInput {
  dispositivoId: string;
  motivo?: string | null;
  /** La clave de un administrador activo, tipeada de nuevo. */
  clave: string;
  ahora: Date;
}

export interface AnularFoliosDeLaCajaOutput {
  dispositivoId: string;
  /** Cuántos se anularon ESTA vez: repetirlo da cero. */
  anulados: number;
  rangos: RangoDeFolios[];
  folios: Array<{ tipoDte: number; folio: number }>;
  /** El día chileno al que pertenecen en el registro de anulados. */
  dia: string;
  motivo: string;
}

/**
 * ANULAR LOS FOLIOS QUE UNA CAJA APARTÓ Y NUNCA USÓ (30-10-2026), cuando el
 * computador se perdió o se reinstaló.
 *
 * Lo apartado no vuelve al lote (RN-31): la caja pudo haberlos impreso sin
 * internet. Si la caja no va a volver, esos números quedan como folios sin
 * documento, y el registro de folios anulados es el lugar donde el sistema
 * anota los folios que se gastaron sin un documento válido. Desde que se
 * anulan, ninguna venta los puede tomar (`anotarEnLaVenta` dice `anulado`).
 *
 * Con la clave de un administrador, siempre: no se deshace, y una venta hecha
 * sin internet que todavía no subió con uno de esos folios queda rechazada.
 * La caja se busca ANTES de la clave (como al eliminar una cuenta): al revés,
 * una caja inventada contestaría distinto según se acertara la clave.
 */
export class AnularFoliosDeLaCajaUseCase {
  constructor(
    private readonly folios: FoliosDeLaCajaRepository,
    private readonly claves: ClaveDeAdminPort,
  ) {}

  async execute(input: AnularFoliosDeLaCajaInput): Promise<AnularFoliosDeLaCajaOutput> {
    const motivo = input.motivo?.trim() || MOTIVO_CAJA_PERDIDA;
    if (motivo.length > MAXIMO_DEL_MOTIVO) {
      throw new MotivoDeAnulacionInvalidoException(MAXIMO_DEL_MOTIVO);
    }
    const bloques = await this.folios.delDispositivo(input.dispositivoId);
    if (bloques.length === 0) {
      throw new CajaInstaladaNoEncontradaException();
    }
    if (!(await this.claves.confirmar(input.clave))) {
      throw new ClaveDeAdminIncorrectaException();
    }

    const dia = diaChileno(input.ahora);
    const folios = await this.folios.anularLosSinUsar({
      dispositivoId: input.dispositivoId,
      motivo,
      dia,
      anuladoEn: input.ahora,
    });
    const tipos = [...new Set(folios.map((f) => f.tipoDte))].sort((a, b) => a - b);
    return {
      dispositivoId: input.dispositivoId,
      anulados: folios.length,
      rangos: tipos.flatMap((tipo) =>
        enRangos(
          tipo,
          folios.filter((f) => f.tipoDte === tipo).map((f) => f.folio),
        ),
      ),
      folios,
      dia,
      motivo,
    };
  }
}
