import { CongelarDocumentoUseCase } from '../documento-venta/congelar-documento.use-case';
import { NotaDebito } from '../../domain/entities/nota-debito.entity';

export class CongelarNotaDebitoUseCase extends CongelarDocumentoUseCase<NotaDebito> {}
