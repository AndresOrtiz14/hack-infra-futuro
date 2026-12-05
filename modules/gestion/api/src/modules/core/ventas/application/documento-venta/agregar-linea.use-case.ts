import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DocumentoVenta } from '../../domain/entities/documento-venta';
import { DocumentoVentaRepository } from '../../domain/repositories/documento-venta.repository';
import { LineaVentaInput, lineaVentaDesde } from '../linea-venta.input';
import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { ComprobanteNoEncontradoException } from '../../ventas.exceptions';
import { CostoAlVenderPort } from '../ports/costo-al-vender.port';

export interface AgregarLineaInput {
  documentoId: string;
  linea: LineaVentaInput;
}

export class AgregarLineaUseCase<T extends DocumentoVenta<any>> {
  constructor(
    private readonly repositorio: DocumentoVentaRepository<T>,
    /**
     * Opcional, y se cablea SOLO para el comprobante de venta.
     *
     * La nota de crédito y la de débito comparten este caso de uso y esta misma
     * tabla de líneas, pero su renglón no es una venta: es una devolución o un
     * ajuste. Congelarles un costo haría que el reporte contara la mercadería
     * dos veces, una al venderla y otra al devolverla.
     */
    private readonly costos?: CostoAlVenderPort,
  ) {}

  async execute(input: AgregarLineaInput): Promise<void> {
    const id = UniqueEntityId.desde(input.documentoId);
    const documento = await this.repositorio.buscarPorId(id);
    if (!documento) {
      throw new ComprobanteNoEncontradoException(input.documentoId);
    }

    // EL COSTO DEL MOMENTO, resuelto por el servidor. Va también acá y no solo
    // al crear el borrador porque el punto de venta arma el documento vacío y
    // le va agregando renglones: por ese camino, que es el normal, la línea
    // nacía sin costo y el reporte volvía a mirar el costo de hoy.
    const nuevaLinea = lineaVentaDesde(await this.prepararLinea(await this.conCostoDelMomento(input.linea)));

    documento.agregarLinea(nuevaLinea);
    await this.antesDeGuardar(nuevaLinea, documento);
    await this.repositorio.guardar(documento);
  }

  /** Lo que el documento concreto quiera revisar del renglón antes de guardarlo. */
  protected async antesDeGuardar(_linea: LineaVenta, _documento: T): Promise<void> {}

  /** Lo que el documento le corrige al renglón antes de agregarlo. La venta le pone la tasa del catálogo. */
  protected prepararLinea(linea: LineaVentaInput): Promise<LineaVentaInput> {
    return Promise.resolve(linea);
  }

  /** Si algo falla, la línea sale sin costo: el margen se corrige, la venta no se cae. */
  private async conCostoDelMomento(linea: LineaVentaInput): Promise<LineaVentaInput> {
    if (this.costos === undefined || !linea.productoId) return linea;
    try {
      const costos = await this.costos.costosDe([linea.productoId]);
      return { ...linea, costoUnitario: costos.get(linea.productoId) ?? null };
    } catch {
      return linea;
    }
  }
}
