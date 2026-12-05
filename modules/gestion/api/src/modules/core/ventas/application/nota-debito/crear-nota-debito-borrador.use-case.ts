import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { NotaDebitoRepository } from '../../domain/repositories/nota-debito.repository';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { LineaVentaInput, lineaVentaDesde } from '../linea-venta.input';
import { NotaDebito } from '../../domain/entities/nota-debito.entity';
import { ComprobanteNoEncontradoException, ComprobanteNoEmitidoException } from '../../ventas.exceptions';
import { CodigoReferenciaSii } from '../../domain/value-objects/codigo-referencia-sii.vo';

export interface CrearNotaDebitoBorradorInput {
  comprobanteId: string;
  motivo: string;
  fecha: Date;
  codRef?: number;
  lineas?: LineaVentaInput[];
}

export interface CrearNotaDebitoBorradorOutput {
  id: string;
}

export class CrearNotaDebitoBorradorUseCase {
  constructor(
    private readonly debitos: NotaDebitoRepository,
    private readonly comprobantes: ComprobanteVentaRepository,
  ) {}

  async execute(input: CrearNotaDebitoBorradorInput): Promise<CrearNotaDebitoBorradorOutput> {
    const comprobanteId = UniqueEntityId.desde(input.comprobanteId);
    const comprobante = await this.comprobantes.buscarPorId(comprobanteId);
    if (!comprobante) {
      throw new ComprobanteNoEncontradoException(comprobanteId.toString());
    }
    // Solo se abre una ND contra una venta que existe tributariamente: emitida
    // (esperando veredicto) o congelada (DTE aceptado). El mismo guard se
    // repite al emitir, por si el estado cambió entre medio.
    if (!comprobante.estado.esEmitida() && !comprobante.estado.esCongelada()) {
      throw new ComprobanteNoEmitidoException(comprobante.id.toString(), comprobante.estado.codigo);
    }

    const nota = NotaDebito.crear({
      comprobanteId,
      motivo: input.motivo,
      fecha: input.fecha,
      codRef: input.codRef ? CodigoReferenciaSii.desdeNumero(input.codRef) : undefined,
      lineas: (input.lineas ?? []).map(lineaVentaDesde),
    });
    await this.debitos.guardar(nota);
    return { id: nota.id.toString() };
  }
}


