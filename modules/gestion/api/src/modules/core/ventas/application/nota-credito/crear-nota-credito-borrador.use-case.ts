import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaCreditoRepository } from '../../domain/repositories/nota-credito.repository';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { LineaVentaInput, lineaVentaDesde } from '../linea-venta.input';
import { NotaCredito } from '../../domain/entities/nota-credito.entity';
import { ComprobanteNoEncontradoException, ComprobanteNoEmitidoException } from '../../ventas.exceptions';
import { CodigoReferenciaSii } from '../../domain/value-objects/codigo-referencia-sii.vo';

export interface CrearNotaCreditoBorradorInput {
  comprobanteId: string;
  motivo: string;
  fecha: Date;
  codRef?: number;
  /**
   * 'efectivo' saca la plata del cajón; 'tarjeta' la saca de la cuenta donde
   * entró el cobro con tarjeta; 'a_favor' deja saldo al cliente. Default 'a_favor'.
   */
  formaDevolucion?: 'efectivo' | 'tarjeta' | 'a_favor';
  lineas?: LineaVentaInput[];
}

export interface CrearNotaCreditoBorradorOutput {
  id: string;
}

export class CrearNotaCreditoBorradorUseCase {
  constructor(
    private readonly notas: NotaCreditoRepository,
    private readonly comprobantes: ComprobanteVentaRepository,
  ) {}

  async execute(input: CrearNotaCreditoBorradorInput): Promise<CrearNotaCreditoBorradorOutput> {
    const comprobanteId = UniqueEntityId.desde(input.comprobanteId);
    const comprobante = await this.comprobantes.buscarPorId(comprobanteId);
    if (!comprobante) {
      throw new ComprobanteNoEncontradoException(comprobanteId.toString());
    }
    // Solo se abre una NC contra una venta que existe tributariamente: emitida
    // (esperando veredicto) o congelada (DTE aceptado). El mismo guard se
    // repite al emitir, por si el estado cambió entre medio.
    if (!comprobante.estado.esEmitida() && !comprobante.estado.esCongelada()) {
      throw new ComprobanteNoEmitidoException(comprobante.id.toString(), comprobante.estado.codigo);
    }

    const nota = NotaCredito.crear({
      comprobanteId,
      motivo: input.motivo,
      fecha: input.fecha,
      codRef: input.codRef ? CodigoReferenciaSii.desdeNumero(input.codRef) : undefined,
      formaDevolucion: input.formaDevolucion,
      lineas: (input.lineas ?? []).map(lineaVentaDesde),
    });
    await this.notas.guardar(nota);
    return { id: nota.id.toString() };
  }
}


