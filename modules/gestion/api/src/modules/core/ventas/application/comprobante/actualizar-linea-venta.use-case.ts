import { ActualizarLineaUseCase } from '../documento-venta/actualizar-linea.use-case';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { RevisarTopeDeDescuento } from '../mostrador/tope-de-descuento';
import { TasaIvaDeProductoPort } from '../ports/tasa-iva-de-producto.port';
import { cambiosLineaVentaDesde } from '../linea-venta.input';
import { EnvaseConProductoException } from '../../ventas.exceptions';

export class ActualizarLineaVentaUseCase extends ActualizarLineaUseCase<ComprobanteVenta> {
  constructor(
    repositorio: ComprobanteVentaRepository,
    /**
     * Opcional. Bajar la cantidad deja el mismo descuento en pesos sobre menos
     * mercadería: el % sube. Sobre el tope se rechaza, igual que al agregarlo.
     */
    private readonly tope?: RevisarTopeDeDescuento,
    /** Opcional: sin él la tasa del renglón queda como la manden. */
    private readonly tasas?: TasaIvaDeProductoPort,
  ) {
    super(repositorio);
  }

  protected override async antesDeGuardar(linea: LineaVenta, documento: ComprobanteVenta): Promise<void> {
    await this.conLaTasaDelCatalogo(linea, documento);
    // Bajarle el precio al renglón también es una rebaja (ver `porcentajeContraLaLista`).
    await this.tope?.revisar([linea], null, undefined, { clienteId: documento.clienteId.toString() });
  }

  /**
   * Un renglón con producto lleva la tasa de su ficha, aunque el cambio traiga
   * otra; y el casco no se convierte en un producto del catálogo, que así
   * saldría sin IVA (auditoría del front 12-11-2026, S40).
   */
  private async conLaTasaDelCatalogo(linea: LineaVenta, documento: ComprobanteVenta): Promise<void> {
    const productoId = linea.productoId?.toString() ?? null;
    if (productoId === null) return;
    if (linea.esGarantiaDeEnvase()) {
      throw new EnvaseConProductoException();
    }
    if (this.tasas === undefined) return;
    const tasa = await this.tasas
      .tasasDe([productoId])
      .then((tasas) => tasas.get(productoId))
      .catch(() => undefined);
    if (tasa !== undefined && tasa !== linea.tasaIva.codigo) {
      documento.actualizarLinea(linea.id, cambiosLineaVentaDesde({ tasaIva: tasa }));
    }
  }
}
