import { CongelarDocumentoUseCase } from '../documento-venta/congelar-documento.use-case';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';

export class CongelarVentaUseCase extends CongelarDocumentoUseCase<ComprobanteVenta> {}

export { CongelarVentaUseCase as CongelarComprobanteUseCase };
