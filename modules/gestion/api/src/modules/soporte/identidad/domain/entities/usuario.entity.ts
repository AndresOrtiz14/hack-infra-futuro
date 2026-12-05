import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { UsuarioActivadoEvent } from '../events/usuario-activado.event';
import { UsuarioCreadoEvent } from '../events/usuario-creado.event';
import { UsuarioDesactivadoEvent } from '../events/usuario-desactivado.event';
import {
  UltimoAdminException,
  UsuarioNoEsAdminException,
  UsuarioYaActivoException,
  UsuarioYaEsAdminException,
  UsuarioYaInactivoException,
  SoloElDuenoPuedeException,
} from '../../identidad.exceptions';
import { ModuloSistema } from '../value-objects/modulo-sistema.vo';
import { NombreUsuario } from '../value-objects/nombre-usuario.vo';
import { PasswordHash } from '../value-objects/password-hash.vo';

export interface UsuarioProps {
  username: NombreUsuario;
  email: Email | null;
  nombre: string;
  /**
   * Qué porcentaje se lleva de lo que COBRA. `null` = no gana comisión.
   *
   * Sobre lo cobrado y no sobre lo vendido: en una distribuidora la mitad de lo
   * que sale del camión queda fiado, y pagar comisión por una venta que todavía
   * no se cobró es pagar dos veces cuando el cliente no paga.
   */
  comisionPorcentaje: number | null;
  passwordHash: PasswordHash;
  esAdmin: boolean;
  activo: boolean;
  modulosPermitidos: ModuloSistema[];
  /**
   * En qué local trabaja. `null` = todos.
   *
   * El vendedor tiene uno fijo y no elige; el admin no tiene ninguno y por eso
   * puede cambiar de local o mirar el consolidado. Es un id crudo y no un VO
   * porque la sucursal vive en `tenancy`: identidad no la gobierna, solo la
   * referencia.
   */
  sucursalId: string | null;
  /**
   * LOS OTROS LOCALES DONDE TRABAJA, además del principal (24-10-2026). Vacío
   * para quien trabaja en uno solo, que sigue como siempre. Con varios, elige
   * en cuál trabaja al entrar o desde el selector del encabezado, sin que se le
   * cierre la sesión. Sin local principal (`null`, todos) no tiene otros.
   * Opcional en las props para no obligar a cada rehidratación vieja.
   */
  otrosLocales?: string[];
  /**
   * Cuándo confirmó que el correo es suyo, o `null` si todavía no.
   *
   * NO bloquea nada: el comerciante tiene que poder vender el mismo día, y
   * frenarlo hasta que abra su bandeja sería frenarle el negocio por un trámite
   * nuestro. Lo que habilita es recuperar la contraseña por correo, que sin
   * esto quedaría abierto a que alguien escriba mal el correo (o el de otro) y
   * le regale el acceso a su cuenta.
   */
  emailVerificadoEl: Date | null;
  /**
   * Cuándo se le cambió la clave (o el local, o se le quitó el rol de
   * administrador) por última vez, o `null` si nunca desde que existe el dato.
   * El nombre quedó del primer uso; la columna no se renombró para no migrar.
   *
   * Es lo que hace que cambiar la clave corte las sesiones abiertas: toda
   * sesión firmada antes de este momento deja de servir (ver
   * `aceptaSesionFirmadaEl`). Sin esto, quien sospechaba que le habían visto
   * la clave la cambiaba, y el que la vio seguía adentro con la sesión que ya
   * tenía abierta, renovándola cada semana.
   *
   * El tope de intentos al entrar también la mira (lo anotado antes no
   * cuenta), así que cambiarle el local a alguien le reinicia ese tope. Se
   * acepta: solo lo hace un administrador, que igual puede liberar la cuenta
   * poniéndole una clave nueva.
   *
   * Opcional en las props para no obligar a cada rehidratación vieja a
   * declararlo: ausente es lo mismo que `null`.
   */
  credencialesCambiadasEl?: Date | null;
  /**
   * Quien creó el negocio (19-10-2026). Nadie más le cambia la clave, el rol,
   * el estado, el correo ni el usuario de entrada: ver `protegerAlDueno`.
   * Opcional por lo mismo que `credencialesCambiadasEl`: ausente es `false`.
   */
  esDueno?: boolean;
}

/**
 * Usuario del tenant. Fusiona User + PerfilUsuario de la referencia Django:
 * el admin ve todos los módulos sin depender de modulosPermitidos; el resto
 * solo los módulos otorgados.
 *
 * Los guards de "último admin activo" reciben el dato por parámetro
 * (esUltimoAdminActivo) porque el agregado no puede contar a los demás
 * usuarios: eso lo calcula application con UsuarioRepository.contarAdminsActivos().
 * El guard de no-auto-desactivarse también vive en application (el dominio
 * no conoce al usuario autenticado del request).
 */
export class Usuario extends AggregateRoot<UsuarioProps> {
  private constructor(props: UsuarioProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static crear(args: {
    username: NombreUsuario;
    passwordHash: PasswordHash;
    nombre?: string;
    email?: Email | null;
    esAdmin?: boolean;
    modulosPermitidos?: ModuloSistema[];
    /** `null` o ausente = trabaja en todos los locales. */
    sucursalId?: string | null;
    /** Los otros locales donde también trabaja (24-10-2026). */
    otrosLocales?: string[];
    /** Solo el primer administrador, el que crea el negocio. */
    esDueno?: boolean;
  }): Usuario {
    const usuario = new Usuario({
      username: args.username,
      email: args.email ?? null,
      nombre: (args.nombre ?? '').trim(),
      comisionPorcentaje: null,
      passwordHash: args.passwordHash,
      esAdmin: args.esAdmin ?? false,
      activo: true,
      modulosPermitidos: Usuario.sinDuplicados(args.modulosPermitidos ?? []),
      sucursalId: args.sucursalId ?? null,
      otrosLocales:
        (args.sucursalId ?? null) === null ? [] : [...new Set(args.otrosLocales ?? [])].filter((o) => o !== args.sucursalId),
      emailVerificadoEl: null,
      credencialesCambiadasEl: null,
      esDueno: args.esDueno === true && (args.esAdmin ?? false),
    });
    usuario.record(
      new UsuarioCreadoEvent(usuario.id.toString(), usuario.username.valor, usuario.esAdmin),
    );
    return usuario;
  }

  /** Rehidrata desde persistencia: sin eventos ni validaciones de transición. */
  static desdePersistencia(props: UsuarioProps, id: UniqueEntityId): Usuario {
    // Sin duplicados también al leer: dos claves de antes que se juntaron en
    // un módulo (`notas_credito` y `notas_debito`) llegan como el mismo.
    return new Usuario({ ...props, modulosPermitidos: Usuario.sinDuplicados(props.modulosPermitidos) }, id);
  }

  /**
   * Deja constancia de que el correo es suyo.
   *
   * Idempotente: el enlace de un correo se puede abrir dos veces (el cliente de
   * correo que precarga los enlaces es un caso real), y la segunda vez no tiene
   * por qué parecer un error ni mover la fecha original.
   */
  confirmarCorreo(ahora: Date): void {
    if (this.props.emailVerificadoEl === null) {
      this.props.emailVerificadoEl = ahora;
    }
  }

  get emailVerificadoEl(): Date | null {
    return this.props.emailVerificadoEl;
  }

  /** Cuándo se le cambió la clave por última vez, o `null`. */
  get credencialesCambiadasEl(): Date | null {
    return this.props.credencialesCambiadasEl ?? null;
  }

  /**
   * ¿Sirve todavía una sesión firmada en ese segundo? Solo si se firmó después
   * del último cambio de clave (o si la clave nunca se cambió).
   *
   * Se compara en segundos, que es la precisión del `iat` de un token: la
   * sesión nueva que se entrega en el mismo segundo del cambio tiene que servir.
   */
  aceptaSesionFirmadaEl(firmadaEnSegundos: number | undefined): boolean {
    const cambio = this.credencialesCambiadasEl;
    if (cambio === null) return true;
    if (firmadaEnSegundos === undefined) return false;
    return firmadaEnSegundos >= Math.floor(cambio.getTime() / 1000);
  }

  private static sinDuplicados(modulos: ModuloSistema[]): ModuloSistema[] {
    const resultado: ModuloSistema[] = [];
    for (const modulo of modulos) {
      if (!resultado.some((m) => m.equals(modulo))) {
        resultado.push(modulo);
      }
    }
    return resultado;
  }

  get username(): NombreUsuario {
    return this.props.username;
  }

  get email(): Email | null {
    return this.props.email;
  }

  get nombre(): string {
    return this.props.nombre;
  }

  /** Su porcentaje de comisión sobre lo cobrado. `null` = no gana comisión. */
  get comisionPorcentaje(): number | null {
    return this.props.comisionPorcentaje;
  }

  /**
   * Fija (o saca) su comisión. Fuera del rango 0 a 100 no significa nada.
   */
  fijarComision(porcentaje: number | null): void {
    if (porcentaje === null) {
      this.props.comisionPorcentaje = null;
      return;
    }
    this.props.comisionPorcentaje = Math.min(100, Math.max(0, Math.round(porcentaje * 100) / 100));
  }

  get passwordHash(): PasswordHash {
    return this.props.passwordHash;
  }

  get esDueno(): boolean {
    return this.props.esDueno === true;
  }

  /**
   * LO DEL DUEÑO LO TOCA SOLO EL DUEÑO. `actorId` es quien hace el cambio (el de
   * la sesión); sin él (un proceso interno, una prueba vieja) no se revisa.
   * `que` completa "Solo el dueño del negocio puede ..."; `salida`, qué hacer
   * en vez de pedírselo a él.
   */
  protegerAlDueno(actorId: string | null | undefined, que: string, salida?: string): void {
    if (!this.esDueno || actorId === undefined || actorId === null) return;
    if (actorId.toLowerCase() !== this.id.toString().toLowerCase()) {
      throw new SoloElDuenoPuedeException(que, salida);
    }
  }

  get esAdmin(): boolean {
    return this.props.esAdmin;
  }

  get activo(): boolean {
    return this.props.activo;
  }

  /** En qué local trabaja, o `null` si trabaja en todos. */
  get sucursalId(): string | null {
    return this.props.sucursalId;
  }

  /** Sus otros locales, además del principal. */
  get otrosLocales(): string[] {
    return [...(this.props.otrosLocales ?? [])];
  }

  /**
   * TODOS los locales donde trabaja, el principal primero. Vacío si trabaja en
   * todos (el administrador sin local).
   */
  get locales(): string[] {
    return this.props.sucursalId === null ? [] : [this.props.sucursalId, ...this.otrosLocales];
  }

  /**
   * Le asigna su local principal y los otros donde también trabaja
   * (24-10-2026). Devuelve si algo cambió y si se le cortaron las sesiones.
   *
   * SE CORTAN LAS SESIONES SI CAMBIA SU LOCAL PRINCIPAL O PIERDE UNO DE LOS
   * OTROS, como siempre que se le cambiaba el local: el token lleva sus
   * locales, y sin el corte seguiría vendiendo y abriendo caja en uno que ya no
   * es suyo hasta el día siguiente. Sumarle un local a los que ya tiene no lo
   * saca del sistema: lo ve la próxima vez que entre.
   */
  asignarLocales(principal: string | null, otros: readonly string[], ahora: Date): { cambio: boolean; cortadas: boolean } {
    const antes = this.locales;
    const otrosLimpios = principal === null ? [] : [...new Set(otros)].filter((o) => o !== principal);
    const despues = principal === null ? [] : [principal, ...otrosLimpios];
    const iguales =
      this.props.sucursalId === principal &&
      otrosLimpios.length === this.otrosLocales.length &&
      otrosLimpios.every((o, i) => o === this.otrosLocales[i]);
    if (iguales) return { cambio: false, cortadas: false };
    const perdioAlguno = this.props.sucursalId !== principal || antes.some((l) => !despues.includes(l));
    this.props.sucursalId = principal;
    this.props.otrosLocales = otrosLimpios;
    if (perdioAlguno) this.cortarSesiones(ahora);
    return { cambio: true, cortadas: perdioAlguno };
  }

  /**
   * Lo asigna a un local, o lo libera de todos con `null`. Devuelve si el local
   * cambió de verdad.
   *
   * CAMBIAR EL LOCAL CORTA SUS SESIONES. El local viaja en el token (el
   * middleware lo lee sin consultar la base), y el token dura ocho horas: sin
   * el corte, quien pasaba del Centro al Norte seguía vendiendo y abriendo caja
   * en el Centro hasta el día siguiente. Reutiliza la misma marca que el cambio
   * de clave porque es la misma regla: toda sesión firmada antes de este
   * momento describe a una persona que ya no es la de ahora.
   *
   * Reenviar el mismo local no corta nada: guardar el formulario sin tocar el
   * selector no tiene por qué sacar a nadie del sistema.
   */
  asignarSucursal(sucursalId: string | null, ahora: Date): boolean {
    if (this.props.sucursalId === sucursalId) return false;
    this.props.sucursalId = sucursalId;
    // Sus otros locales siguen, salvo el que pasó a ser el principal; "todos"
    // no tiene otros (24-10-2026).
    this.props.otrosLocales = sucursalId === null ? [] : this.otrosLocales.filter((o) => o !== sucursalId);
    this.cortarSesiones(ahora);
    return true;
  }

  /**
   * Toda sesión firmada antes de `ahora` deja de servir, en todos los
   * dispositivos (ver `aceptaSesionFirmadaEl`).
   */
  private cortarSesiones(ahora: Date): void {
    this.props.credencialesCambiadasEl = ahora;
  }

  get modulosPermitidos(): ModuloSistema[] {
    return [...this.props.modulosPermitidos];
  }

  /**
   * Desactiva la cuenta sin borrarla (conserva la trazabilidad de auditoría).
   * @param esUltimoAdminActivo true si este usuario es el único admin activo
   *   del tenant (lo calcula application con contarAdminsActivos()).
   */
  desactivar(esUltimoAdminActivo: boolean): void {
    if (!this.props.activo) {
      throw new UsuarioYaInactivoException(this.props.username.valor);
    }
    if (this.props.esAdmin && esUltimoAdminActivo) {
      throw new UltimoAdminException(this.props.username.valor);
    }
    this.props.activo = false;
    this.record(new UsuarioDesactivadoEvent(this.id.toString(), this.props.username.valor));
  }

  /**
   * VOLVER A ACTIVAR A ALGUIEN NO REVIVE SUS SESIONES DE ANTES (13-11-2026).
   *
   * Desactivar no marcaba ningún corte: mientras la cuenta estaba inactiva la
   * sesión se rechazaba, pero al reactivarla volvía a servir, porque la
   * renovación dura siete días desde el último uso. Teléfono perdido, se
   * desactiva a la persona, se la reactiva a los dos días, y el teléfono
   * entraba de nuevo. Con el corte acá, quien vuelve tiene que entrar otra vez.
   */
  activar(ahora: Date): void {
    if (this.props.activo) {
      throw new UsuarioYaActivoException(this.props.username.valor);
    }
    this.props.activo = true;
    this.cortarSesiones(ahora);
    this.record(new UsuarioActivadoEvent(this.id.toString(), this.props.username.valor));
  }

  /** Agrega módulos al set permitido (idempotente: sin duplicados). */
  otorgarModulos(modulos: ModuloSistema[]): void {
    this.props.modulosPermitidos = Usuario.sinDuplicados([
      ...this.props.modulosPermitidos,
      ...modulos,
    ]);
  }

  /** Quita módulos del set permitido (los ausentes se ignoran). */
  revocarModulos(modulos: ModuloSistema[]): void {
    this.props.modulosPermitidos = this.props.modulosPermitidos.filter(
      (m) => !modulos.some((r) => r.equals(m)),
    );
  }

  promoverAAdmin(): void {
    if (this.props.esAdmin) {
      throw new UsuarioYaEsAdminException(this.props.username.valor);
    }
    this.props.esAdmin = true;
  }

  /**
   * Le quita el rol de admin. Mismo guard que desactivar: degradar al único
   * admin activo también dejaría el tenant sin administración.
   */
  degradar(esUltimoAdminActivo: boolean, ahora: Date): void {
    if (!this.props.esAdmin) {
      throw new UsuarioNoEsAdminException(this.props.username.valor);
    }
    if (this.props.activo && esUltimoAdminActivo) {
      throw new UltimoAdminException(this.props.username.valor);
    }
    this.props.esAdmin = false;
    // Y CORTA SUS SESIONES: el token lleva `esAdmin`, y con eso el middleware
    // decide si puede mirar "Todos los locales". Sin el corte, el que dejó de
    // ser administrador seguía viendo la caja y las ventas de todos los
    // locales hasta que su sesión venciera sola.
    this.cortarSesiones(ahora);
  }

  /** El hash ya viene calculado por infraestructura; acá solo se reemplaza. */
  /**
   * Corrige los datos de la persona. Ausente = no se toca; `null` en el email
   * lo saca.
   *
   * El `username` NO se toca acá: es con lo que entra al sistema y es único por
   * tenant, así que esa comprobación vive en el caso de uso.
   *
   * Hacía falta porque un usuario mal cargado (el nombre con una letra de
   * menos, el correo de otra persona) no tenía forma de arreglarse: había que
   * desactivarlo y crear otro, con lo que las ventas viejas quedaban a nombre
   * de alguien que "ya no trabaja acá".
   */
  corregir(cambios: { nombre?: string; email?: Email | null; comisionPorcentaje?: number | null }): void {
    if (cambios.comisionPorcentaje !== undefined) {
      this.fijarComision(cambios.comisionPorcentaje);
    }
    if (cambios.nombre !== undefined) {
      this.props.nombre = cambios.nombre.trim();
    }
    if (cambios.email !== undefined) {
      // UN CORREO NUEVO NACE SIN CONFIRMAR. Si conservara la marca del
      // anterior, un admin le podía poner su propio correo al dueño y pedir
      // "olvidé mi clave": el enlace le llegaba a él, con la cuenta del dueño
      // adentro. El dueño de la casilla nueva la confirma con el enlace de
      // siempre.
      const antes = this.props.email?.valor ?? null;
      const despues = cambios.email?.valor ?? null;
      if (antes !== despues) {
        this.props.emailVerificadoEl = null;
      }
      this.props.email = cambios.email;
    }
  }

  /** Cambia el `username` con el que entra. Su unicidad la verifica el caso de uso. */
  cambiarUsername(nuevo: NombreUsuario): void {
    this.props.username = nuevo;
  }

  /**
   * Reemplaza la clave y deja anotado cuándo: desde ese momento, toda sesión
   * firmada antes deja de servir, en todos los dispositivos.
   */
  cambiarPasswordHash(nuevoHash: PasswordHash, ahora: Date): void {
    this.props.passwordHash = nuevoHash;
    this.cortarSesiones(ahora);
  }

  /** Un inactivo no accede a nada; el admin accede a todo; el resto, a lo otorgado. */
  puedeAcceder(modulo: ModuloSistema): boolean {
    if (!this.props.activo) {
      return false;
    }
    if (this.props.esAdmin) {
      return true;
    }
    return this.props.modulosPermitidos.some((m) => m.equals(modulo));
  }
}
