import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoTributarioRepository } from '../../domain/repositories/documento-tributario.repository';
import {
  FoliosDeLaCajaRepository,
  ResultadoDeApartarFolio,
} from '../../domain/repositories/folios-de-la-caja.repository';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { FolioDeLaCajaNoValeException } from '../../fiscal.exceptions';

export interface AnotarFolioDeLaCajaInput {
  ventaId: string;
  dispositivoId: string;
  /** Con al menos un renglón con IVA es boleta (39); toda exenta, boleta exenta (41). */
  afecta: boolean;
  folio: number;
  ahora: Date;
}

/**
 * LA VENTA DE LA CAJA DICE CON QUÉ FOLIO SE IMPRIMIÓ (30-10-2026).
 *
 * Lo llama ventas ANTES de emitir la venta, para que un folio que no vale
 * rechace la venta sin gastar un número de la secuencia interna. Después,
 * cuando fiscal arma el documento (`EmitirDteParaVentaUseCase`), encuentra el
 * folio anotado y lo usa en vez de pedir uno.
 *
 * El folio vale si está apartado para ESA caja, del tipo de la venta, en el
 * ambiente en que se emite, ninguna otra venta lo usó y no se anuló porque la
 * caja se dio por perdida. El reintento de la
 * misma venta con el mismo folio no cambia nada; con otro, se rechaza.
 */
export class AnotarFolioDeLaCajaUseCase {
  constructor(
    private readonly folios: FoliosDeLaCajaRepository,
    private readonly documentos: DocumentoTributarioRepository,
  ) {}

  async execute(input: AnotarFolioDeLaCajaInput): Promise<void> {
    const tipoDte = input.afecta ? TipoDte.BOLETA : TipoDte.BOLETA_EXENTA;
    const papel = input.afecta ? 'boleta' : 'boleta exenta';
    if (!Number.isInteger(input.folio) || input.folio <= 0) {
      throw new FolioDeLaCajaNoValeException(
        'El folio de la boleta tiene que ser un número entero mayor que cero.',
      );
    }

    // Una venta que ya tiene documento ya tiene su folio para el SII, y no se
    // le cambia: la que subió primero sin folio de la caja y ahora reintenta
    // con uno no puede terminar con dos números.
    const documento = await this.documentos.buscarPorOrigen(UniqueEntityId.desde(input.ventaId));
    if (documento !== null && documento.folio !== null && documento.folio.valor !== input.folio) {
      throw new FolioDeLaCajaNoValeException(
        `Esta venta ya salió con el folio ${documento.folio.valor} y no se le puede cambiar por el ${input.folio}.`,
      );
    }

    const resultado = await this.folios.anotarEnLaVenta({
      ventaId: input.ventaId,
      dispositivoId: input.dispositivoId,
      tipoDte,
      folio: input.folio,
      usadoEn: input.ahora,
    });
    const problema = PROBLEMA[resultado]?.(input.folio, papel);
    if (problema !== undefined) {
      throw new FolioDeLaCajaNoValeException(problema);
    }
  }
}

const PROBLEMA: Partial<Record<ResultadoDeApartarFolio, (folio: number, papel: string) => string>> =
  {
    no_esta_apartado: (folio, papel) =>
      `El folio ${folio} no está apartado para ninguna caja como ${papel}. ` +
      'Revisa que la caja tenga sus folios al día y que la venta sea del tipo de boleta de esos folios.',
    de_otra_caja: (folio) =>
      `El folio ${folio} está apartado para otra caja, no para esta. Cada caja imprime solo con sus folios.`,
    usado_por_otra_venta: (folio) =>
      `El folio ${folio} ya lo usó otra venta. Un folio va en una sola boleta.`,
    la_venta_tiene_otro: (folio) =>
      `Esta venta ya quedó con otro folio de la caja y no se le puede cambiar por el ${folio}.`,
    anulado: (folio) =>
      `El folio ${folio} se anuló porque la caja se dio por perdida, y ya no vale para ninguna boleta. ` +
      'Esta venta no puede subir con él: revísala con quien administra la boleta electrónica.',
  };
