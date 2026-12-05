import { diaChileno } from '@shared/domain/dia-chileno';
import { Entity } from '@shared/domain/entity';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';

export type EstadoDelCobroDeAdicionales = 'pendiente' | 'pagada' | 'rechazada';

/** Un intento al día, y al tercero rechazado se deja de insistir. */
export const INTENTOS_DEL_COBRO_DE_ADICIONALES = 3;

export interface CobroDeAdicionalesProps {
  negocioId: string;
  /** El día chileno en que parte el período: uno por negocio y período. */
  periodoDesde: string;
  monto: number;
  referencia: string;
  estado: EstadoDelCobroDeAdicionales;
  intentos: number;
  ordenDePago: string | null;
  ultimoIntentoEl: Date | null;
  creadoEl: Date;
  actualizadoEl: Date;
}

/**
 * EL COBRO MENSUAL DE LOS ADICIONALES DE UN PLAN ANUAL.
 *
 * La suscripción del año no se toca, así que estos se cobran aparte, un mes a
 * la vez. La fila existe ANTES de cobrar y su referencia es estable: repetir
 * nunca cobra dos veces.
 */
export class CobroDeAdicionales extends Entity<CobroDeAdicionalesProps> {
  private constructor(props: CobroDeAdicionalesProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static pendiente(
    args: { negocioId: string; periodoDesde: string; monto: number; referencia: string },
    ahora: Date,
  ): CobroDeAdicionales {
    return new CobroDeAdicionales({
      ...args,
      estado: 'pendiente',
      intentos: 0,
      ordenDePago: null,
      ultimoIntentoEl: null,
      creadoEl: ahora,
      actualizadoEl: ahora,
    });
  }

  /**
   * El período ya quedó cubierto por lo proporcional de una compra a mitad de
   * mes: el cron no tiene nada que cobrar. `monto` puede ser cero, si el
   * proporcional no llegó al mínimo.
   */
  static cubierto(
    args: { negocioId: string; periodoDesde: string; monto: number; referencia: string; ordenDePago: string | null },
    ahora: Date,
  ): CobroDeAdicionales {
    return new CobroDeAdicionales({
      ...args,
      estado: 'pagada',
      intentos: args.monto > 0 ? 1 : 0,
      ultimoIntentoEl: args.monto > 0 ? ahora : null,
      creadoEl: ahora,
      actualizadoEl: ahora,
    });
  }

  static desdePersistencia(props: CobroDeAdicionalesProps, id: UniqueEntityId): CobroDeAdicionales {
    return new CobroDeAdicionales(props, id);
  }

  /** Sigue sin cobrarse y hoy todavía no se intentó. */
  puedeIntentarseEl(ahora: Date): boolean {
    const ultimo = this.props.ultimoIntentoEl;
    return this.props.estado === 'pendiente' && (ultimo === null || diaChileno(ultimo) !== diaChileno(ahora));
  }

  marcarPagado(ordenDePago: string | null, ahora: Date): void {
    this.props.estado = 'pagada';
    this.props.intentos += 1;
    this.props.ordenDePago = ordenDePago;
    this.props.ultimoIntentoEl = ahora;
    this.props.actualizadoEl = ahora;
  }

  /** Vuelve a pendiente, con este monto: contratar de nuevo en el mismo mes reusa la fila. */
  reabrir(monto: number, ahora: Date): void {
    this.props.estado = 'pendiente';
    this.props.monto = monto;
    this.props.intentos = 0;
    this.props.ultimoIntentoEl = null;
    this.props.actualizadoEl = ahora;
  }

  /** El primer mes al activar el plan no se reintenta: rechazado una vez, se acabó. */
  rechazarDeUnaVez(ahora: Date): void {
    this.props.intentos += 1;
    this.props.estado = 'rechazada';
    this.props.ultimoIntentoEl = ahora;
    this.props.actualizadoEl = ahora;
  }

  /** La tarjeta lo rechazó. Devuelve si con este se acabaron los intentos. */
  registrarRechazo(ahora: Date): boolean {
    this.props.intentos += 1;
    this.props.ultimoIntentoEl = ahora;
    this.props.actualizadoEl = ahora;
    if (this.props.intentos >= INTENTOS_DEL_COBRO_DE_ADICIONALES) {
      this.props.estado = 'rechazada';
      return true;
    }
    return false;
  }

  get negocioId(): string {
    return this.props.negocioId;
  }

  get periodoDesde(): string {
    return this.props.periodoDesde;
  }

  get monto(): number {
    return this.props.monto;
  }

  get referencia(): string {
    return this.props.referencia;
  }

  get estado(): EstadoDelCobroDeAdicionales {
    return this.props.estado;
  }

  get intentos(): number {
    return this.props.intentos;
  }

  get ordenDePago(): string | null {
    return this.props.ordenDePago;
  }

  get ultimoIntentoEl(): Date | null {
    return this.props.ultimoIntentoEl;
  }

  get creadoEl(): Date {
    return this.props.creadoEl;
  }

  get actualizadoEl(): Date {
    return this.props.actualizadoEl;
  }
}
