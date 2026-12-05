import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Email } from '@shared/domain/value-objects/email.vo';
import { DatosContacto } from '../value-objects/datos-contacto.vo';
import { ClienteCreadoEvent } from '../events/cliente-creado.event';
import { ClienteDesactivadoEvent } from '../events/cliente-desactivado.event';
import {
  NombreClienteVacioException,
  ConsumidorFinalConRutException,
  ConsumidorFinalIntocableException,
} from '../../clientes.exceptions';

export interface ClienteProps {
  nombre: string;
  rut: Rut | null;
  datosContacto: DatosContacto;
  esConsumidorFinal: boolean;
  activo: boolean;
  notas: string;
  razonSocial: string;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  /**
   * HASTA CUÁNTO SE LE FÍA, en pesos. `null` = sin tope.
   *
   * "Ya te debe mucho" es una conversación que el almacenero tiene todas las
   * semanas y que hasta acá el sistema no ayudaba a tener: la deuda se veía,
   * pero nada frenaba, así que el número crecía hasta que era tarde. El tope no
   * es una prohibición: es el momento en que alguien MIRA antes de seguir
   * fiando, y el dueño puede autorizar igual.
   *
   * `null` y no 0 a propósito: 0 es "a este no se le fía nada", que es una
   * decisión distinta de "no le puse tope".
   */
  topeFiado: number | null;
  /**
   * EL CORREO DE INTERCAMBIO del cliente: la casilla donde recibe sus facturas
   * electrónicas, la que declaró ante el SII. Es a donde la ley manda enviarle
   * el XML de cada factura y nota que se le emite.
   *
   * Opcional y aparte del correo de contacto: muchas empresas tienen una
   * casilla solo para eso (dte@empresa.cl) que nadie lee a mano. Si falta, la
   * factura sale al correo de contacto.
   */
  correoIntercambio?: Email | null;
}

/** Lo que se puede corregir del contacto. Ausente = no se toca; `null` lo borra. */
export interface CambiosContacto {
  direccion?: string | null;
  telefono?: string | null;
  email?: Email | null;
}

/**
 * La ficha corregible de un cliente. Ausente = no se toca.
 *
 * El RUT queda afuera a propósito: es único por tenant y esa comprobación
 * necesita ver a los demás clientes, así que vive en el caso de uso.
 */
export interface CambiosCliente {
  nombre?: string;
  notas?: string;
  contacto?: CambiosContacto;
  razonSocial?: string | null;
  giro?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
  /** `null` lo borra. */
  correoIntercambio?: Email | null;
}

export interface CrearClienteParams {
  nombre: string;
  rut?: Rut | null;
  datosContacto?: DatosContacto;
  notas?: string;
  razonSocial?: string;
  giro?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
  correoIntercambio?: Email | null;
}

/** Nombre con que se siembra la contraparte de mostrador al crear el negocio. */
export const NOMBRE_CONSUMIDOR_FINAL = 'Consumidor Final';

/**
 * Agregado Cliente: el cliente final de cada pyme (en la referencia Django es
 * `Empresa`, con el RUT en `Empresa.cuit`). Incluye el caso especial
 * "Consumidor Final": contraparte anónima de las boletas de mostrador,
 * sembrada por tenant, sin RUT y que no puede desactivarse.
 */
export class Cliente extends AggregateRoot<ClienteProps> {
  private constructor(props: ClienteProps, id?: UniqueEntityId) {
    super(props, id);
  }

  /** RN-01/RN-02: nombre obligatorio; RUT opcional pero válido (lo garantiza el VO Rut). */
  static crear(params: CrearClienteParams): Cliente {
    const nombre = Cliente.validarNombre(params.nombre);
    const cliente = new Cliente({
      nombre,
      rut: params.rut ?? null,
      datosContacto: params.datosContacto ?? DatosContacto.vacio(),
      esConsumidorFinal: false,
      activo: true,
      notas: (params.notas ?? '').trim(),
      razonSocial: params.razonSocial?.trim() || nombre,
      giro: params.giro?.trim() || null,
      direccion: params.direccion?.trim() || null,
      comuna: params.comuna?.trim() || null,
      ciudad: params.ciudad?.trim() || null,
      topeFiado: null,
      correoIntercambio: params.correoIntercambio ?? null,
    });
    cliente.record(
      new ClienteCreadoEvent(cliente.id.toString(), nombre, cliente.props.rut?.valor ?? null, false),
    );
    return cliente;
  }

  /**
   * Fábrica especial (RN-03/RN-04): crea la contraparte "Consumidor Final"
   * para boletas de mostrador. Nace sin RUT y nunca podrá desactivarse.
   */
  /** Hasta cuánto se le fía. `null` = sin tope. */
  get topeFiado(): number | null {
    return this.props.topeFiado;
  }

  /**
   * Fija (o saca) el tope de fiado.
   *
   * Un tope negativo no significa nada, y 0 sí: "a este no se le fía".
   */
  fijarTopeFiado(tope: number | null): void {
    if (tope === null) {
      this.props.topeFiado = null;
      return;
    }
    this.props.topeFiado = Math.max(0, Math.round(tope));
  }

  static crearConsumidorFinal(): Cliente {
    const cliente = new Cliente({
      nombre: NOMBRE_CONSUMIDOR_FINAL,
      rut: null,
      datosContacto: DatosContacto.vacio(),
      esConsumidorFinal: true,
      activo: true,
      notas: '',
      // El consumidor final no tiene cuenta: es la boleta de mostrador.
      topeFiado: null,
      razonSocial: NOMBRE_CONSUMIDOR_FINAL,
      giro: null,
      direccion: null,
      comuna: null,
      ciudad: null,
    });
    cliente.record(new ClienteCreadoEvent(cliente.id.toString(), NOMBRE_CONSUMIDOR_FINAL, null, true));
    return cliente;
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones (el estado guardado ya fue válido). */
  static desdePersistencia(props: ClienteProps, id: UniqueEntityId): Cliente {
    return new Cliente(props, id);
  }

  /** RN-01: el nombre nuevo tampoco puede ser vacío. */
  renombrar(nuevoNombre: string): void {
    this.props.nombre = Cliente.validarNombre(nuevoNombre);
  }

  actualizarContacto(datosContacto: DatosContacto): void {
    this.props.datosContacto = datosContacto;
  }

  /**
   * Asigna o corrige el RUT (en la referencia Django `editar_cliente` permite
   * editar el cuit). `null` lo quita. RN-03: el Consumidor Final no lleva RUT.
   */
  asignarRut(rut: Rut | null): void {
    if (this.props.esConsumidorFinal && rut !== null) {
      throw new ConsumidorFinalConRutException();
    }
    this.props.rut = rut;
  }

  actualizarNotas(notas: string): void {
    this.props.notas = notas.trim();
  }

  actualizarDatosFiscales(
    razonSocial: string | null,
    giro: string | null,
    direccion: string | null,
    comuna: string | null,
    ciudad: string | null,
  ): void {
    if (this.props.esConsumidorFinal) {
      throw new ConsumidorFinalIntocableException();
    }
    this.props.razonSocial = (razonSocial || '').trim() || this.props.nombre;
    this.props.giro = giro?.trim() || null;
    this.props.direccion = direccion?.trim() || null;
    this.props.comuna = comuna?.trim() || null;
    this.props.ciudad = ciudad?.trim() || null;
  }

  /**
   * Corrige la ficha del cliente. Ausente = no se toca; `null` borra el dato.
   *
   * POR QUÉ EXISTE: `actualizarDatosFiscales` recibe los cinco campos siempre, y
   * el que solo quería corregir el giro mandaba el resto vacío y le borraba al
   * cliente la razón social, la dirección y la comuna. Con la factura a medio
   * emitir, encima. Lo mismo con el contacto: `actualizarContacto` reemplaza el
   * VO entero, así que tocar el teléfono borraba el correo.
   *
   * El RUT NO se toca acá: tiene unicidad por tenant, que solo el caso de uso
   * puede verificar.
   */
  corregir(cambios: CambiosCliente): void {
    const nombre = cambios.nombre !== undefined ? Cliente.validarNombre(cambios.nombre) : undefined;

    const tocaFiscales =
      cambios.razonSocial !== undefined ||
      cambios.giro !== undefined ||
      cambios.direccion !== undefined ||
      cambios.comuna !== undefined ||
      cambios.ciudad !== undefined ||
      cambios.correoIntercambio !== undefined;
    if (tocaFiscales && this.props.esConsumidorFinal) {
      throw new ConsumidorFinalIntocableException();
    }

    if (nombre !== undefined) {
      this.props.nombre = nombre;
    }
    if (cambios.notas !== undefined) {
      this.props.notas = cambios.notas.trim();
    }
    if (cambios.contacto !== undefined) {
      this.props.datosContacto = DatosContacto.crear({
        // Lo que no viene queda como está: es la diferencia entre corregir el
        // teléfono y borrar el correo sin darse cuenta.
        direccion:
          cambios.contacto.direccion !== undefined
            ? cambios.contacto.direccion
            : this.props.datosContacto.direccion,
        telefono:
          cambios.contacto.telefono !== undefined
            ? cambios.contacto.telefono
            : this.props.datosContacto.telefono,
        email:
          cambios.contacto.email !== undefined ? cambios.contacto.email : this.props.datosContacto.email,
      });
    }
    if (cambios.razonSocial !== undefined) {
      // Vacía vuelve al nombre de fantasía, igual que al crear el cliente.
      this.props.razonSocial = (cambios.razonSocial || '').trim() || this.props.nombre;
    }
    if (cambios.giro !== undefined) {
      this.props.giro = cambios.giro?.trim() || null;
    }
    if (cambios.direccion !== undefined) {
      this.props.direccion = cambios.direccion?.trim() || null;
    }
    if (cambios.comuna !== undefined) {
      this.props.comuna = cambios.comuna?.trim() || null;
    }
    if (cambios.ciudad !== undefined) {
      this.props.ciudad = cambios.ciudad?.trim() || null;
    }
    if (cambios.correoIntercambio !== undefined) {
      this.props.correoIntercambio = cambios.correoIntercambio;
    }
  }

  /**
   * Soft delete (RN-04/RN-05): el cliente deja de ofrecerse para ventas nuevas.
   * Idempotente; el Consumidor Final no puede desactivarse.
   */
  desactivar(): void {
    if (this.props.esConsumidorFinal) {
      throw new ConsumidorFinalIntocableException();
    }
    if (!this.props.activo) {
      return;
    }
    this.props.activo = false;
    this.record(new ClienteDesactivadoEvent(this.id.toString(), this.props.nombre));
  }

  /** Reactiva un cliente desactivado. Idempotente. */
  activar(): void {
    this.props.activo = true;
  }

  private static validarNombre(nombre: string): string {
    const limpio = (nombre ?? '').trim();
    if (limpio === '') {
      throw new NombreClienteVacioException();
    }
    return limpio;
  }

  get nombre(): string {
    return this.props.nombre;
  }

  get rut(): Rut | null {
    return this.props.rut;
  }

  get datosContacto(): DatosContacto {
    return this.props.datosContacto;
  }

  get esConsumidorFinal(): boolean {
    return this.props.esConsumidorFinal;
  }

  get activo(): boolean {
    return this.props.activo;
  }

  get notas(): string {
    return this.props.notas;
  }

  get razonSocial(): string {
    return this.props.razonSocial;
  }

  get giro(): string | null {
    return this.props.giro;
  }

  get direccion(): string | null {
    return this.props.direccion;
  }

  get comuna(): string | null {
    return this.props.comuna;
  }

  get ciudad(): string | null {
    return this.props.ciudad;
  }

  /** La casilla de intercambio, o `null` si no la tiene cargada. */
  get correoIntercambio(): Email | null {
    return this.props.correoIntercambio ?? null;
  }

  esAptoParaFactura(): boolean {
    return !!this.props.rut && 
           !!this.props.razonSocial && 
           !!this.props.giro && 
           !!this.props.direccion && 
           !!this.props.comuna;
  }
}
