import { RechazarDocumentoUseCase } from '../documento-venta/rechazar-documento.use-case';
import { NotaDebito } from '../../domain/entities/nota-debito.entity';

export class RechazarNotaDebitoUseCase extends RechazarDocumentoUseCase<NotaDebito> {}
