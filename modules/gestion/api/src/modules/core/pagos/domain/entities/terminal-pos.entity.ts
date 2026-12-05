import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ProveedorPos } from '../value-objects/proveedor-pos.vo';
import { NombreDeMaquinaVacioException, TerminalPosInactivaException } from '../../pagos.exceptions';

export interface TerminalPosProps {
  /** Nombre con el que la ve el cajero ("Caja 1", "La de la entrada"). */
  nombre: string;
  proveedor: ProveedorPos;
  /**
   * Identificador de la máquina ante su proveedor: el serial del equipo en
   * TUU ("TJ44245N20440"), el id "modelo__serie" en Mercado Pago, etc.
   */
  serial: string;
  /**
   * La cuenta del negocio en el proveedor, que es la dueña de la credencial.
   * La máquina ya no guarda API key ni token: renovar el token de Mercado
   * Pago o cambiar la API key de TUU no obliga a tocar cada caja.
   */
  conexionId: UniqueEntityId;
  /**
   * El local donde está la máquina. Null solo en las que vienen de antes y no
   * tenían local: se asignan a la casa matriz al migrar, y si el negocio no
   * tiene casa matriz quedan sin local hasta que el dueño las edite.
   */
  sucursalId: UniqueEntityId | null;
  /**
   * La cuenta de caja donde entra lo que cobra ("Mercado Pago por cobrar" del
   * local, M3-RF2). Null en las que vienen de antes, hasta que se editen.
   */
  cuentaId: UniqueEntityId | null;
  activa: boolean;
}

export interface ConectarTerminalParams {
  nombre: string;
  proveedor: ProveedorPos;
  serial: string;
  conexionId: UniqueEntityId;
  sucursalId: UniqueEntityId;
  cuentaId: UniqueEntityId;
  id?: UniqueEntityId;
}

/**
 * Una máquina POS física del negocio, registrada para recibir cobros desde
 * la caja. Cuelga de una conexión (la cuenta en el proveedor), está en un
 * local y deja lo que cobra en su cuenta de caja.
 */
export class TerminalPos extends AggregateRoot<TerminalPosProps> {
  private constructor(props: TerminalPosProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static conectar(params: ConectarTerminalParams): TerminalPos {
    return new TerminalPos(
      {
        nombre: TerminalPos.limpiarNombre(params.nombre),
        proveedor: params.proveedor,
        serial: params.serial.trim(),
        conexionId: params.conexionId,
        sucursalId: params.sucursalId,
        cuentaId: params.cuentaId,
        activa: true,
      },
      params.id,
    );
  }

  static desdePersistencia(props: TerminalPosProps, id: UniqueEntityId): TerminalPos {
    return new TerminalPos(props, id);
  }

  /** Valida que la terminal esté en condiciones de recibir un cobro. */
  exigirOperativa(): void {
    if (!this.props.activa) {
      throw new TerminalPosInactivaException(this.props.nombre);
    }
  }

  renombrar(nombre: string): void {
    this.props.nombre = TerminalPos.limpiarNombre(nombre);
  }

  /** Cambia de local, y con el local, de cuenta: la plata entra donde está la máquina. */
  moverA(sucursalId: UniqueEntityId, cuentaId: UniqueEntityId): void {
    this.props.sucursalId = sucursalId;
    this.props.cuentaId = cuentaId;
  }

  darDeBaja(): void {
    this.props.activa = false;
  }

  reactivar(): void {
    this.props.activa = true;
  }

  /** ¿Es esta máquina, en esta conexión? */
  esLaMaquina(conexionId: UniqueEntityId, serial: string): boolean {
    return this.props.conexionId.equals(conexionId) && this.props.serial === serial.trim();
  }

  private static limpiarNombre(nombre: string): string {
    const limpio = (nombre ?? '').trim();
    if (limpio === '') {
      throw new NombreDeMaquinaVacioException();
    }
    return limpio;
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get proveedor(): ProveedorPos {
    return this.props.proveedor;
  }

  get serial(): string {
    return this.props.serial;
  }

  get conexionId(): UniqueEntityId {
    return this.props.conexionId;
  }

  get sucursalId(): UniqueEntityId | null {
    return this.props.sucursalId;
  }

  get cuentaId(): UniqueEntityId | null {
    return this.props.cuentaId;
  }

  get activa(): boolean {
    return this.props.activa;
  }
}
