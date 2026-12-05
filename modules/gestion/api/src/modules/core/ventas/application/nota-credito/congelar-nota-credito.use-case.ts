import { CongelarDocumentoUseCase } from '../documento-venta/congelar-documento.use-case';
import { NotaCredito } from '../../domain/entities/nota-credito.entity';

export class CongelarNotaCreditoUseCase extends CongelarDocumentoUseCase<NotaCredito> {}
