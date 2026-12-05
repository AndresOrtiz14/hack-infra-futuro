import { AgregarLineaUseCase } from '../documento-venta/agregar-linea.use-case';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';
import { ComprobanteVentaRepository } from '../../domain/repositories/comprobante-venta.repository';
import { LineaVenta } from '../../domain/entities/linea-venta.entity';
import { CostoAlVenderPort } from '../ports/costo-al-vender.port';
import { RevisarTopeDeDescuento } from '../mostrador/tope-de-descuento';
import { LineaVentaInput } from '../linea-venta.input';
import { TasaIvaDeProductoPort } from '../ports/tasa-iva-de-producto.port';
import { conLaTasaDelCatalogo } from './tasa-del-catalogo';

export class AgregarLineaVentaUseCase extends AgregarLineaUseCase<ComprobanteVenta> {
  constructor(
    repositorio: ComprobanteVentaRepository,
    costos?: CostoAlVenderPort,
    /**
     * Opcional. Un renglón agregado de a uno no trae autorización: sobre el
     * tope, se rechaza. Si no, bastaba con abrir la venta vacía y agregarle el
     * renglón con el descuento que se quisiera.
     */
    private readonly tope?: RevisarTopeDeDescuento,
    private readonly tasas?: TasaIvaDeProductoPort,
  ) {
    super(repositorio, costos);
  }

  /** La tasa del producto la pone el catálogo, no el que llama (S40). */
  protected override async prepararLinea(linea: LineaVentaInput): Promise<LineaVentaInput> {
    const [corregida] = await conLaTasaDelCatalogo([linea], this.tasas);
    return corregida;
  }

  protected override async antesDeGuardar(linea: LineaVenta, documento: ComprobanteVenta): Promise<void> {
    // El precio del renglón también se compara con el catálogo para ese cliente.
    await this.tope?.revisar([linea], null, undefined, { clienteId: documento.clienteId.toString() });
  }
}
