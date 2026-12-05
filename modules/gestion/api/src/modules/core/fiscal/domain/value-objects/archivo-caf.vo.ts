import { ValueObject } from '@shared/domain/value-object';
import { ErrorDeFiscal } from '../../fiscal.exceptions';

export interface ArchivoCafProps {
  contenidoXml: string;
}

export class ArchivoCafInvalidoException extends ErrorDeFiscal {
  readonly code = 'ARCHIVO_CAF_INVALIDO';

  constructor() {
    super('El contenido del archivo de folios no es válido o está vacío.');
  }
}

/**
 * Representa el archivo XML del Código de Autorización de Folios (CAF)
 * entregado por el SII.
 */
export class ArchivoCaf extends ValueObject<ArchivoCafProps> {
  static crear(props: ArchivoCafProps): ArchivoCaf {
    if (!props.contenidoXml || props.contenidoXml.trim() === '') {
      throw new ArchivoCafInvalidoException();
    }
    // TODO: validar que sea un XML válido si es necesario (ej: contiene <AUTORIZACION>)
    
    return new ArchivoCaf(props);
  }

  get contenidoXml(): string {
    return this.props.contenidoXml;
  }
}
