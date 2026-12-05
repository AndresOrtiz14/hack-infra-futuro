import { RechazarDocumentoUseCase } from '../documento-venta/rechazar-documento.use-case';
import { NotaCredito } from '../../domain/entities/nota-credito.entity';

export class RechazarNotaCreditoUseCase extends RechazarDocumentoUseCase<NotaCredito> {}
