import { RechazarDocumentoUseCase } from '../documento-venta/rechazar-documento.use-case';
import { ComprobanteVenta } from '../../domain/entities/comprobante-venta.entity';

export class RechazarVentaUseCase extends RechazarDocumentoUseCase<ComprobanteVenta> {}

export { RechazarVentaUseCase as RechazarComprobanteUseCase };
