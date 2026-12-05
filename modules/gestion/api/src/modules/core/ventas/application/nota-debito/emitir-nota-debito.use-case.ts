import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { EventPublisher } from '@shared/application/event-publisher';
import { NotaDebitoRepository } from '../../domain/repositories/nota-debito.repository';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { ReceptorFiscal } from '../../domain/value-objects/receptor-fiscal.vo';
import { ReferenciaComprobante } from '../../domain/snapshot-fiscal';
import { NotaDebitoNoEncontradaException, ComprobanteNoEncontradoException, ComprobanteNoEmitidoException } from '../../ventas.exceptions';



export interface EmitirNotaDebitoInput {
  documentoId: string;
}

export interface EmitirNotaDebitoOutput {
  correlativo: number;
}

/**
 * Emite la nota de débito (DTE 56). A diferencia de la NC no tiene tope (RN-13):
 * sirve para recargos, fletes adicionales o intereses por mora. Reutiliza el
 * receptor ya congelado del comprobante original y lo referencia (sin folio, que
 * resuelve fiscal).
 */
export class EmitirNotaDebitoUseCase {
  constructor(
    private readonly debitos: NotaDebitoRepository,
    private readonly comprobantes: ComprobanteVentaRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: EmitirNotaDebitoInput): Promise<EmitirNotaDebitoOutput> {
    const nota = await this.debitos.buscarPorId(UniqueEntityId.desde(input.documentoId));
    if (nota == null) {
      throw new NotaDebitoNoEncontradaException(input.documentoId);
    }
    const comprobante = await this.comprobantes.buscarPorId(nota.comprobanteId);
    if (comprobante == null) {
      throw new ComprobanteNoEncontradoException(nota.comprobanteId.toString());
    }

    // RN-F1: Validar que el comprobante esté congelado
    if (!comprobante.estado.esCongelada() || comprobante.folio === null) {
      throw new ComprobanteNoEmitidoException(comprobante.id.toString(), comprobante.estado.codigo); // Or a new Exception
    }

    const receptor = comprobante.receptor ?? ReceptorFiscal.consumidorFinal();
    const referencia: ReferenciaComprobante = {
      tipoDocumento: comprobante.tipoDocumento.codigo,
      folioOriginal: comprobante.folio,
      fecha: comprobante.fecha,
      codRef: nota.codRef.valor,
    };

    // Track P2: el correlativo se lee y la ND se persiste dentro de una sola
    // sección crítica bloqueada por tenant (el adapter real usa un advisory
    // lock transaccional de Postgres) — dos emisiones concurrentes de ND
    // nunca pueden leer el mismo máximo.
    //
    // P5: el id de la nota viaja para que el adapter la RELEA dentro del
    // candado — el doble POST de emitir devuelve el mismo correlativo.
    const notaEmitida = await this.debitos.emitirContraComprobante(nota.comprobanteId, nota.id, (correlativo) => {
      nota.emitir(correlativo, receptor, referencia, new Date(), comprobante.formaPago.valor);
      return nota;
    });

    await this.publisher.publish(notaEmitida.pullDomainEvents());
    return { correlativo: notaEmitida.correlativo as number };
  }
}
