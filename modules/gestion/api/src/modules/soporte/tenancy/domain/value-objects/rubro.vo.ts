import { ValueObject } from '@shared/domain/value-object';
import { RubroInvalidoException } from '../../tenancy.exceptions';

/**
 * LOS CUATRO RUBROS (24-10-2026, decisión del dueño). Eran siete, y tres
 * pares eran el mismo negocio con otro nombre: el genérico, el almacén y la
 * verdulería se juntaron en "Almacén, minimarket o verdulería", y la bodega y
 * la distribuidora en "Mayorista o distribuidora".
 */
export type CodigoRubro = 'almacen' | 'botilleria' | 'panaderia' | 'distribuidora';

const CODIGOS_RUBRO: readonly CodigoRubro[] = ['almacen', 'botilleria', 'panaderia', 'distribuidora'];

/**
 * LOS RUBROS QUE SE JUNTARON, Y A CUÁL PASARON. La migración del catálogo
 * nuevo ya los tradujo en la base, pero el registro de la vitrina de antes, o
 * un enlace guardado con `?rubro=verduleria`, los siguen mandando.
 */
export const RUBROS_QUE_SE_JUNTARON: Readonly<Record<string, CodigoRubro>> = {
  generico: 'almacen',
  verduleria: 'almacen',
  bodega: 'distribuidora',
};

interface RubroProps {
  codigo: CodigoRubro;
}

/**
 * Rubro del negocio del tenant. Cada rubro trae un preset de terminología,
 * módulos y colores (ver `domain/rubro-presets.ts`, portado de
 * `core/rubros.py` de la referencia Django).
 */
export class Rubro extends ValueObject<RubroProps> {
  static readonly ALMACEN = new Rubro({ codigo: 'almacen' });
  static readonly BOTILLERIA = new Rubro({ codigo: 'botilleria' });
  static readonly PANADERIA = new Rubro({ codigo: 'panaderia' });
  static readonly DISTRIBUIDORA = new Rubro({ codigo: 'distribuidora' });

  private constructor(props: RubroProps) {
    super(props);
  }

  static desdeCodigo(codigo: string): Rubro {
    const deHoy = RUBROS_QUE_SE_JUNTARON[codigo] ?? codigo;
    if (!CODIGOS_RUBRO.includes(deHoy as CodigoRubro)) {
      throw new RubroInvalidoException(codigo);
    }
    return new Rubro({ codigo: deHoy as CodigoRubro });
  }

  get codigo(): CodigoRubro {
    return this.props.codigo;
  }

  override toString(): string {
    return this.props.codigo;
  }
}
