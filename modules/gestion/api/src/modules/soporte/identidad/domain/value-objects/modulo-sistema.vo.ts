import { ValueObject } from '@shared/domain/value-object';
import { CLAVES_MODULO, traducirClaveModulo, traducirClavesModulo } from '@shared/domain/catalogo-modulos';
import type { ClaveModulo } from '@shared/domain/catalogo-modulos';
import { ModuloDesconocidoException } from '../../identidad.exceptions';

/**
 * Catálogo cerrado de módulos del sistema (claves del nav). Portado de
 * core/permisos.py (MODULOS) con dos ajustes para el sistema nuevo:
 *  - 'facturas' → 'ventas' (en Chile el módulo emite boletas Y facturas).
 *  - se agregan 'notas_debito' y 'fiscal' (integración SII).
 * El detalle del mapeo está en el spec.md del módulo.
 *
 * Las claves y su tipo salen del CATÁLOGO ÚNICO, no de una lista propia. Antes
 * había tres listas que no coincidían (esta, los cuatro flags de tenancy y otra
 * en el front): el front mostraba 10 de estas 15 claves, así que cinco módulos
 * no se podían repartir desde ninguna pantalla. Ahora agregar un módulo es una
 * entrada en `shared/domain/catalogo-modulos` y las tres se enteran solas.
 *
 * Se reexportan desde acá porque medio repo las importa de este archivo.
 */
export { CLAVES_MODULO };
export type { ClaveModulo };

interface ModuloSistemaProps {
  clave: ClaveModulo;
}

/** Módulo del sistema al que se puede otorgar acceso por usuario. */
export class ModuloSistema extends ValueObject<ModuloSistemaProps> {
  private constructor(props: ModuloSistemaProps) {
    super(props);
  }

  static desdeClave(clave: string): ModuloSistema {
    // La clave llega como `string` (de la base, de un JWT, del front), así que
    // acá se ensancha el arreglo para preguntar; el tipo cerrado sirve arriba,
    // donde la clave se escribe a mano.
    //
    // Antes de preguntar se traduce: una clave que se juntó con otra el
    // 24-10-2026 (`notas_debito`, `merma`, `rutas`...) se lee como el módulo
    // junto. Una que nunca existió, o una que salió del sistema, lanza: para
    // las listas, que pueden traer de esas, está `desdeClaves`.
    const deHoy = traducirClaveModulo(clave);
    if (deHoy === null || !(CLAVES_MODULO as readonly string[]).includes(deHoy)) {
      throw new ModuloDesconocidoException(clave);
    }
    return new ModuloSistema({ clave: deHoy as ClaveModulo });
  }

  /**
   * Una lista de claves como llega de la base, de un token o del front: con
   * las viejas traducidas, sin las que salieron del sistema y sin repetir.
   *
   * POR QUÉ EXISTE: una lista guardada antes del 24-10-2026 podía traer
   * `caja_completa` o `restriccion_alcohol`, que ya no son módulos. Leerla
   * con `desdeClave` lanzaba, y la persona no podía ni entrar. Una clave que
   * nunca existió sí lanza: eso es un error de quien la mandó.
   */
  static desdeClaves(claves: readonly string[]): ModuloSistema[] {
    return traducirClavesModulo(claves).map((clave) => ModuloSistema.desdeClave(clave));
  }

  /** El catálogo completo (útil para "otorgar todo" y para la UI de permisos). */
  static todos(): ModuloSistema[] {
    return CLAVES_MODULO.map((clave) => new ModuloSistema({ clave }));
  }

  get clave(): ClaveModulo {
    return this.props.clave;
  }

  override toString(): string {
    return this.clave;
  }
}
