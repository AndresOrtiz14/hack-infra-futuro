import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ErrorDeTesoreria } from '../../tesoreria.exceptions';

export class ServicioInvalidoException extends ErrorDeTesoreria {
  readonly code = 'SERVICIO_INVALIDO';

  constructor(motivo: string) {
    super(`El servicio no se puede guardar: ${motivo}.`);
  }
}

export class OperacionDeServicioInvalidaException extends ErrorDeTesoreria {
  readonly code = 'OPERACION_SERVICIO_INVALIDA';

  constructor(motivo: string) {
    super(motivo);
  }
}

/** Cómo se gana la comisión: un porcentaje de lo recibido, o un monto fijo. */
export type TipoComision = 'porcentaje' | 'fijo';

export interface ServicioDeTercerosProps {
  nombre: string;
  tipoComision: TipoComision;
  /** Porcentaje (1 a 100) o pesos fijos, según el tipo. */
  valor: number;
  activo: boolean;
}

/**
 * RECARGAS Y PAGO DE CUENTAS: plata que pasa por la caja y NO es del negocio.
 *
 * El cliente entra, deja $5.000 para cargar el celular y se va. Esos $5.000
 * están en el cajón, pero casi todos son de la compañía: lo que gana el almacén
 * es la comisión. Lo mismo con el pago de una cuenta de luz o la carga de la
 * Bip.
 *
 * POR QUÉ NO PUEDE CARGARSE COMO UNA VENTA, que era la única forma que había:
 * una venta de $5.000 le declara al SII $798 de IVA débito por plata que nunca
 * fue suya. El comerciante termina pagando IVA de más todos los meses, y encima
 * sus reportes dicen que vendió mucho más de lo que vendió, así que ni el
 * margen ni "cuánto vendí" significan nada.
 *
 * Acá se registra por lo que es: entra plata a la caja, una parte es la
 * comisión (lo único que el negocio ganó) y el resto hay que rendirlo.
 */
export class ServicioDeTerceros extends AggregateRoot<ServicioDeTercerosProps> {
  private constructor(props: ServicioDeTercerosProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(datos: { nombre: string; tipoComision: TipoComision; valor: number }): ServicioDeTerceros {
    const nombre = datos.nombre.trim();
    if (nombre === '') {
      throw new ServicioInvalidoException('necesita un nombre, como "Recarga Entel"');
    }
    if (!Number.isFinite(datos.valor) || datos.valor < 0) {
      throw new ServicioInvalidoException('la comisión no puede ser negativa');
    }
    if (datos.tipoComision === 'porcentaje' && datos.valor > 100) {
      throw new ServicioInvalidoException('un porcentaje no puede pasar de 100');
    }
    return new ServicioDeTerceros({
      nombre,
      tipoComision: datos.tipoComision,
      valor: Math.round(datos.valor * 100) / 100,
      activo: true,
    });
  }

  static desdePersistencia(props: ServicioDeTercerosProps, id: UniqueEntityId): ServicioDeTerceros {
    return new ServicioDeTerceros(props, id);
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get tipoComision(): TipoComision {
    return this.props.tipoComision;
  }

  get valor(): number {
    return this.props.valor;
  }

  get activo(): boolean {
    return this.props.activo;
  }

  /**
   * CORRIGE LA COMISIÓN (o el nombre) sin dar de baja el servicio.
   *
   * Las compañías cambian lo que pagan, y antes la única salida era apagar el
   * servicio y crear otro igual. Lo ya registrado no cambia: cada operación
   * guardó su comisión.
   */
  corregir(cambios: { nombre?: string; tipoComision?: TipoComision; valor?: number }): void {
    const nombre = cambios.nombre === undefined ? this.props.nombre : cambios.nombre.trim();
    const tipo = cambios.tipoComision ?? this.props.tipoComision;
    const valor = cambios.valor ?? this.props.valor;
    if (nombre === '') {
      throw new ServicioInvalidoException('necesita un nombre, como "Recarga Entel"');
    }
    if (!Number.isFinite(valor) || valor < 0) {
      throw new ServicioInvalidoException('la comisión no puede ser negativa');
    }
    if (tipo === 'porcentaje' && valor > 100) {
      throw new ServicioInvalidoException('un porcentaje no puede pasar de 100');
    }
    this.props.nombre = nombre;
    this.props.tipoComision = tipo;
    this.props.valor = Math.round(valor * 100) / 100;
  }

  activar(): void {
    this.props.activo = true;
  }

  desactivar(): void {
    this.props.activo = false;
  }

  /**
   * Cuánto de lo recibido se queda el negocio.
   *
   * Nunca más que lo recibido: una comisión mal cargada puede dejar sin margen,
   * pero no puede hacer que el negocio le deba plata a la compañía por atender.
   */
  comisionPara(recibido: number): number {
    const monto = Math.max(0, Math.round(recibido));
    const comision =
      this.props.tipoComision === 'porcentaje'
        ? Math.round((monto * this.props.valor) / 100)
        : Math.round(this.props.valor);
    return Math.max(0, Math.min(comision, monto));
  }
}
