import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { SucursalAbierta } from '../events/sucursal-abierta.event';
import { SucursalReabierta } from '../events/sucursal-reabierta.event';
import {
  CodigoSiiInvalidoException,
  NombreSucursalVacioException,
  SucursalYaActivaException,
  SucursalYaInactivaException,
  HoraDeCierreInvalidaException,
} from '../../tenancy.exceptions';

export interface SucursalProps {
  nombre: string;
  /**
   * Código de sucursal del SII, opcional.
   *
   * El SII lo asigna al declarar direcciones adicionales del contribuyente y
   * viaja en cada DTE emitido desde ese local. Los folios y el CAF NO son por
   * sucursal: son del RUT, y se comparten entre todos los locales.
   */
  codigoSii: string | null;
  direccion: string | null;
  /**
   * La comuna del local. Va con la dirección en las boletas y facturas que
   * salen de este local (`DirOrigen` y `CmnaOrigen` ante el SII): sin ella el
   * documento lleva la dirección del negocio.
   */
  comuna: string | null;
  /**
   * La casa matriz: la sucursal que existe desde siempre.
   *
   * Todo tenant tiene exactamente una, y no se puede desactivar: es donde
   * quedó parado todo lo que se registró antes de que existieran las
   * sucursales, y dejar ese local sin operación dejaría huérfano el historial.
   */
  esCasaMatriz: boolean;
  activa: boolean;
  /**
   * C5 del cierre de caja: la hora a la que este local cierra, "HH:MM" en
   * hora chilena. Opcional: solo con ella suena el recordatorio "la caja
   * sigue abierta". Sin ella, no hay recordatorio para este local.
   */
  horaDeCierre: string | null;
}

export interface CrearSucursalArgs {
  nombre: string;
  codigoSii?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  esCasaMatriz?: boolean;
}

/**
 * Un local del negocio: su propio stock, su propia caja y sus propias ventas.
 *
 * POR QUÉ EXISTE: hasta acá el sistema asumía un solo local por empresa. El
 * plan Pyme vende dos, y "dos locales" no es una etiqueta cosmética — es que
 * las existencias de uno no son las del otro, y que el arqueo de una caja no
 * puede incluir la plata de la otra. Ver `PLAN-PRODUCTO.md` §6.
 *
 * Vive en `tenancy` y no en un módulo propio porque es una dimensión del
 * tenant, igual que su configuración: los módulos operativos la consumen, no
 * la gobiernan.
 */
export class Sucursal extends AggregateRoot<SucursalProps> {
  private constructor(props: SucursalProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(args: CrearSucursalArgs, id?: UniqueEntityId): Sucursal {
    return new Sucursal(
      {
        nombre: Sucursal.validarNombre(args.nombre),
        codigoSii: Sucursal.validarCodigoSii(args.codigoSii),
        direccion: Sucursal.limpiar(args.direccion),
        comuna: Sucursal.limpiar(args.comuna),
        esCasaMatriz: args.esCasaMatriz ?? false,
        activa: true,
        horaDeCierre: null,
      },
      id,
    );
  }

  /** Rehidrata desde persistencia: sin validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: SucursalProps, id: UniqueEntityId): Sucursal {
    return new Sucursal(props, id);
  }

  /**
   * Registra `sucursal.abierta`, el evento que siembra el local (la caja de
   * efectivo en tesorería y la ficha de stock de cada producto en inventario).
   *
   * Es un método aparte y NO parte de `crear` a propósito: la casa matriz del
   * alta de un negocio también pasa por `crear`, pero SU siembra cuelga de
   * `tenant.creado` — si `crear` registrara el evento siempre, el primer local
   * dispararía las dos siembras a la vez. Lo llama `AbrirSucursalUseCase` (el
   * segundo local en adelante), y desde la auditoría del 24-08 el evento queda
   * en el agregado para que el repositorio lo encole en el MISMO commit que la
   * fila: un local que existe sin su evento de siembra es un local sin caja.
   */
  registrarApertura(): void {
    this.record(new SucursalAbierta(this.id.toString(), this.props.nombre, this.props.esCasaMatriz));
  }

  /** Corrige los datos del local. Ausente = no se toca; vacío o `null` borra el dato. */
  corregir(cambios: {
    nombre?: string;
    codigoSii?: string | null;
    direccion?: string | null;
    comuna?: string | null;
    horaDeCierre?: string | null;
  }): void {
    const nombre = cambios.nombre !== undefined ? Sucursal.validarNombre(cambios.nombre) : undefined;
    if (nombre !== undefined) {
      this.props.nombre = nombre;
    }
    if (cambios.codigoSii !== undefined) {
      this.props.codigoSii = Sucursal.validarCodigoSii(cambios.codigoSii);
    }
    if (cambios.direccion !== undefined) {
      this.props.direccion = Sucursal.limpiar(cambios.direccion);
    }
    if (cambios.comuna !== undefined) {
      this.props.comuna = Sucursal.limpiar(cambios.comuna);
    }
    if (cambios.horaDeCierre !== undefined) {
      this.props.horaDeCierre = Sucursal.validarHora(cambios.horaDeCierre);
    }
  }

  /** "HH:MM" de 24 horas, o null para apagar el recordatorio. */
  private static validarHora(valor?: string | null): string | null {
    const limpio = (valor ?? '').trim();
    if (limpio === '') return null;
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(limpio)) {
      throw new HoraDeCierreInvalidaException(limpio);
    }
    return limpio;
  }

  /**
   * Cierra el local: deja de ofrecerse para operar, sin borrar su historial.
   *
   * La casa matriz no se puede cerrar: es donde está parado todo lo anterior a
   * las sucursales, y sin ella ese historial no tendría dónde vivir.
   */
  desactivar(): void {
    if (this.props.esCasaMatriz) {
      throw new SucursalYaInactivaException(
        'El local principal no se puede cerrar: es donde queda el historial del negocio.',
      );
    }
    if (!this.props.activa) {
      throw new SucursalYaInactivaException('Este local ya está cerrado.');
    }
    this.props.activa = false;
  }

  /**
   * Vuelve a abrir el local. Registra `sucursal.reabierta` para que inventario
   * le abra la ficha a lo que se creó mientras estuvo cerrado (24-10-2026).
   */
  reactivar(): void {
    if (this.props.activa) {
      throw new SucursalYaActivaException();
    }
    this.props.activa = true;
    this.record(new SucursalReabierta(this.id.toString(), this.props.nombre));
  }

  private static validarNombre(nombre: string): string {
    const limpio = (nombre ?? '').trim();
    if (limpio === '') {
      throw new NombreSucursalVacioException();
    }
    return limpio;
  }

  /**
   * EL CÓDIGO DEL SII ES UN NÚMERO (01-12-2026). Va en `CdgSIISucur` de cada
   * documento que sale del local, y el esquema del SII pide un entero positivo
   * de hasta 9 cifras. Antes se guardaba cualquier texto ("Sucursal 2",
   * "81.234.567") y el SII botaba el sobre entero, con las boletas de los otros
   * locales. Vacío sigue siendo "sin código": el documento sale como casa matriz.
   */
  private static validarCodigoSii(valor?: string | null): string | null {
    const limpio = Sucursal.limpiar(valor);
    if (limpio === null) return null;
    if (!/^\d{1,9}$/.test(limpio) || Number(limpio) === 0) {
      throw new CodigoSiiInvalidoException(limpio);
    }
    return limpio;
  }

  private static limpiar(valor?: string | null): string | null {
    const limpio = (valor ?? '').trim();
    return limpio === '' ? null : limpio;
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get codigoSii(): string | null {
    return this.props.codigoSii;
  }

  get direccion(): string | null {
    return this.props.direccion;
  }

  get comuna(): string | null {
    return this.props.comuna;
  }

  /**
   * La dirección que llevan los documentos que salen de este local, o `null`
   * si tienen que llevar la del negocio.
   *
   * Solo cuando el local tiene la dirección Y la comuna: el SII pide las dos, y
   * una dirección sin comuna mezclada con la comuna del negocio sería una
   * dirección que no existe. La casa matriz siempre va con la del negocio, que
   * es la declarada al SII en los datos del emisor.
   */
  direccionParaDocumentos(): { direccion: string; comuna: string } | null {
    if (this.props.esCasaMatriz || this.props.direccion === null || this.props.comuna === null) {
      return null;
    }
    return { direccion: this.props.direccion, comuna: this.props.comuna };
  }

  get esCasaMatriz(): boolean {
    return this.props.esCasaMatriz;
  }

  get horaDeCierre(): string | null {
    return this.props.horaDeCierre;
  }

  get activa(): boolean {
    return this.props.activa;
  }
}
