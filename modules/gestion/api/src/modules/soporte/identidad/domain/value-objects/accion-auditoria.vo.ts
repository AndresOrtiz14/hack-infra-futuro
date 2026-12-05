import { ValueObject } from '@shared/domain/value-object';
import { AccionAuditoriaDesconocidaException } from '../../identidad.exceptions';

/**
 * Catálogo cerrado de acciones auditables. Portado de las CATEGORIAS de
 * RegistroAuditoria (core/models.py) con ajustes: 'afip' → 'fiscal'
 * (acá el organismo es el SII) y se agregan 'anular' y 'logout'.
 */
export const CLAVES_ACCION_AUDITORIA = [
  'crear',
  'editar',
  'anular',
  'eliminar',
  'estado',
  'cobro',
  'fiscal',
  'ver',
  'exportar',
  'login',
  'logout',
  'otro',
] as const;

export type ClaveAccionAuditoria = (typeof CLAVES_ACCION_AUDITORIA)[number];

interface AccionAuditoriaProps {
  clave: ClaveAccionAuditoria;
}

/** Qué tipo de acción quedó registrada en la bitácora. */
export class AccionAuditoria extends ValueObject<AccionAuditoriaProps> {
  private constructor(props: AccionAuditoriaProps) {
    super(props);
  }

  static desdeClave(clave: string): AccionAuditoria {
    if (!(CLAVES_ACCION_AUDITORIA as readonly string[]).includes(clave)) {
      throw new AccionAuditoriaDesconocidaException(clave);
    }
    return new AccionAuditoria({ clave: clave as ClaveAccionAuditoria });
  }

  get clave(): ClaveAccionAuditoria {
    return this.props.clave;
  }

  override toString(): string {
    return this.clave;
  }
}
