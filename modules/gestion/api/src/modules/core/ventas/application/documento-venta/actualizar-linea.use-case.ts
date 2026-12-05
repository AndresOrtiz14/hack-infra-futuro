import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoVenta } from '../../domain/entities/documento-venta';
import { DocumentoVentaRepository } from '../../domain/repositories/documento-venta.repository';
import { ActualizarLineaVentaInput, cambiosLineaVentaDesde } from '../linea-venta.input';
import { ComprobanteNoEncontradoException } from '../../ventas.exceptions';
import { LineaVenta } from '../../domain/entities/linea-venta.entity';

export interface ActualizarLineaInput {
  documentoId: string;
  lineaId: string;
  cambios: ActualizarLineaVentaInput;
}

export class ActualizarLineaUseCase<T extends DocumentoVenta<any>> {
  constructor(private readonly repositorio: DocumentoVentaRepository<T>) {}

  async execute(input: ActualizarLineaInput): Promise<void> {
    const id = UniqueEntityId.desde(input.documentoId);
    const documento = await this.repositorio.buscarPorId(id);
    if (!documento) {
      throw new ComprobanteNoEncontradoException(input.documentoId);
    }

    const lineaId = UniqueEntityId.desde(input.lineaId);
    documento.actualizarLinea(lineaId, cambiosLineaVentaDesde(input.cambios));
    const actualizada = documento.lineas.find((l) => l.id.equals(lineaId));
    if (actualizada !== undefined) await this.antesDeGuardar(actualizada, documento);
    await this.repositorio.guardar(documento);
  }

  /** Lo que el documento concreto quiera revisar del renglón cambiado antes de guardarlo. */
  protected async antesDeGuardar(_linea: LineaVenta, _documento: T): Promise<void> {}
}
