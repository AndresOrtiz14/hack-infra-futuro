import { AnularDocumentoUseCase } from '../documento-venta/anular-documento.use-case';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';

export class AnularVentaUseCase extends AnularDocumentoUseCase<ComprobanteVenta> {}

export { AnularVentaUseCase as AnularComprobanteUseCase };
