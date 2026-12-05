import { AggregateRoot } from '@shared/domain/aggregate-root';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { FormaDeConectar, ProveedorPos } from '../value-objects/proveedor-pos.vo';
import { EstadoConexionPos } from '../value-objects/estado-conexion-pos.vo';
import { CredencialPos, TokensOAuth, secretoDe } from '../value-objects/credencial-pos';
import {
  ConexionNoDisponibleException,
  ConexionSinRenovacionException,
  CredencialPegadaMalFormadaException,
  ProveedorNoSeConectaAsiException,
} from '../../pagos.exceptions';

/**
 * Lo más largo que aceptamos como credencial pegada: las API keys de TUU son
 * bastante más cortas, y un Access Token de Mercado Pago ronda los 75.
 */
const LARGO_MAXIMO_CREDENCIAL = 200;

export interface ConexionPosProps {
  proveedor: ProveedorPos;
  estado: EstadoConexionPos;
  credencial: CredencialPos;
  /**
   * Cómo reconoce el dueño la cuenta ("tienda@correo.cl"). Solo informativo:
   * null en TUU, que no tiene cómo contarnos de quién es la API key.
   */
  cuenta: string | null;
  /**
   * El id de la cuenta ante el proveedor (el `user_id` de Mercado Pago). Con él
   * se sabe de qué negocio es un aviso que llega sin sesión, y se reconoce que
   * el dueño volvió a conectar la misma cuenta en vez de sumar otra.
   */
  cuentaProveedorId: string | null;
  /** Por qué quedó vencida o con error, en palabras para el dueño. */
  motivo: string | null;
  creadaEl: Date;
  actualizadaEl: Date;
  desconectadaEl: Date | null;
  /**
   * Control de versión. Mercado Pago cambia el refresh token cada vez que se
   * renueva, así que dos renovaciones a la vez dejan a una con un token ya
   * usado; y una renovación que termina después de "desconectar" resucitaría
   * la credencial que el dueño quiso borrar. El repositorio solo guarda si
   * nadie la cambió desde que se leyó.
   */
  version: number;
}

export interface ConectarPorOAuthParams {
  proveedor: ProveedorPos;
  tokens: TokensOAuth;
  cuenta: string | null;
  cuentaProveedorId: string | null;
  ahora: Date;
  id?: UniqueEntityId;
}

export interface ConectarPegandoCredencialParams {
  proveedor: ProveedorPos;
  /** La credencial de la cuenta del dueño, ya limpia. */
  credencial: string;
  ahora: Date;
  id?: UniqueEntityId;
}

/**
 * LA CUENTA DEL NEGOCIO EN UN PROVEEDOR DE MÁQUINAS.
 *
 * Se conecta de dos formas: con un botón (OAuth, Mercado Pago y el simulado) o
 * pegando la credencial de la cuenta, que es una sola para todas sus máquinas
 * (TUU siempre, Mercado Pago mientras el botón no esté habilitado). Las
 * máquinas cuelgan de acá: la credencial es de la conexión, no de cada máquina,
 * y así renovar el token o cambiar la credencial no obliga a tocar cada caja.
 */
export class ConexionPos extends AggregateRoot<ConexionPosProps> {
  private constructor(props: ConexionPosProps, id?: UniqueEntityId) {
    super(props, id);
  }

  static conectarPorOAuth(params: ConectarPorOAuthParams): ConexionPos {
    if (!params.proveedor.seConectaPorOAuth()) {
      throw new ProveedorNoSeConectaAsiException(params.proveedor.nombreVisible, 'con un botón');
    }
    return new ConexionPos(
      {
        proveedor: params.proveedor,
        estado: EstadoConexionPos.CONECTADA,
        credencial: { tipo: 'oauth', ...params.tokens },
        cuenta: params.cuenta,
        cuentaProveedorId: params.cuentaProveedorId,
        motivo: null,
        creadaEl: params.ahora,
        actualizadaEl: params.ahora,
        desconectadaEl: null,
        version: 0,
      },
      params.id,
    );
  }

  /**
   * El dueño pegó la credencial de su cuenta. No hay refresh token: esta
   * conexión no se renueva sola ni vence por fecha, y si el proveedor deja de
   * aceptarla, el dueño pega la nueva.
   */
  static conectarPegandoCredencial(params: ConectarPegandoCredencialParams): ConexionPos {
    if (!params.proveedor.seConectaPegandoCredencial()) {
      throw new ProveedorNoSeConectaAsiException(params.proveedor.nombreVisible, 'pegando la llave de la máquina');
    }
    return new ConexionPos(
      {
        proveedor: params.proveedor,
        estado: EstadoConexionPos.CONECTADA,
        credencial: {
          tipo: 'api_key',
          apiKey: ConexionPos.limpiarCredencialPegada(params.proveedor, params.credencial),
        },
        cuenta: null,
        cuentaProveedorId: null,
        motivo: null,
        creadaEl: params.ahora,
        actualizadaEl: params.ahora,
        desconectadaEl: null,
        version: 0,
      },
      params.id,
    );
  }

  /**
   * GETNET O TRANSBANK POR EL AGENTE DEL LOCAL (29-10-2026), de un toque. No
   * guarda credencial: el servidor no le habla a la máquina, se la habla el
   * agente instalado en el computador de la caja, y lo que el servidor cree es
   * la constancia que el agente firma al terminar cada cobro.
   */
  static conectarPorElAgente(params: {
    proveedor: ProveedorPos;
    ahora: Date;
    id?: UniqueEntityId;
  }): ConexionPos {
    if (!params.proveedor.cobraPorElAgente()) {
      throw new ProveedorNoSeConectaAsiException(params.proveedor.nombreVisible, 'de un toque');
    }
    const por = params.proveedor.vaPorCable()
      ? 'por el cable del computador'
      : 'por el wifi del local';
    return new ConexionPos(
      {
        proveedor: params.proveedor,
        estado: EstadoConexionPos.CONECTADA,
        credencial: { tipo: 'ninguna' },
        cuenta: `${params.proveedor.nombreVisible} ${por}`,
        cuentaProveedorId: null,
        motivo: null,
        creadaEl: params.ahora,
        actualizadaEl: params.ahora,
        desconectadaEl: null,
        version: 0,
      },
      params.id,
    );
  }

  static desdePersistencia(props: ConexionPosProps, id: UniqueEntityId): ConexionPos {
    return new ConexionPos(props, id);
  }

  /**
   * La credencial tal como se pegó, sin los espacios que arrastra el copiar y
   * pegar. Vacía, con un espacio en medio o absurdamente larga no es una
   * credencial: el mensaje dice de dónde copiarla de nuevo.
   */
  static limpiarCredencialPegada(proveedor: ProveedorPos, credencial: string): string {
    const limpia = (credencial ?? '').trim();
    if (limpia === '' || limpia.length > LARGO_MAXIMO_CREDENCIAL || /\s/.test(limpia)) {
      throw new CredencialPegadaMalFormadaException(proveedor.dondeSeCopiaLaCredencial);
    }
    return limpia;
  }

  /** ¿Es esta la misma credencial? Para no sumar dos conexiones por un doble clic. */
  tieneLaCredencial(credencial: string): boolean {
    return this.props.credencial.tipo === 'api_key' && this.props.credencial.apiKey === credencial.trim();
  }

  /**
   * Cómo quedó conectada, para que la pantalla lo diga en la tarjeta: la de
   * OAuth es la del botón, la que guarda una credencial pegada es la otra.
   *
   * Una conexión desconectada ya no tiene credencial (se borra al cortarla), y
   * ahí solo queda deducirlo del proveedor. No se muestra ninguna: la pantalla
   * lista las vigentes.
   */
  conectadaPor(): FormaDeConectar {
    if (this.props.proveedor.cobraPorElAgente()) {
      return this.props.proveedor.vaPorCable() ? 'cable_del_local' : 'red_del_local';
    }
    if (this.props.credencial.tipo === 'oauth') {
      return 'boton';
    }
    if (this.props.credencial.tipo === 'api_key') {
      return 'credencial';
    }
    return this.props.proveedor.seConectaPorOAuth() ? 'boton' : 'credencial';
  }

  /**
   * El dueño volvió a apretar "Conectar" con la misma cuenta: tokens nuevos,
   * y la conexión vuelve a servir aunque estuviera vencida o desconectada.
   * Las máquinas que se apagaron al desconectar siguen apagadas: se prenden
   * una por una, a propósito.
   */
  reconectarPorOAuth(tokens: TokensOAuth, cuenta: string | null, ahora: Date): void {
    if (!this.props.proveedor.seConectaPorOAuth()) {
      throw new ProveedorNoSeConectaAsiException(this.props.proveedor.nombreVisible, 'con un botón');
    }
    this.props.credencial = { tipo: 'oauth', ...tokens };
    this.props.cuenta = cuenta ?? this.props.cuenta;
    this.props.estado = EstadoConexionPos.CONECTADA;
    this.props.motivo = null;
    this.props.desconectadaEl = null;
    this.props.actualizadaEl = ahora;
  }

  /**
   * El dueño volvió a pegar la credencial de su cuenta, porque la que estaba
   * dejó de servir (la regeneró en el proveedor, o se la revocaron). La
   * conexión vuelve a estar conectada y SUS MÁQUINAS SIGUEN COLGANDO DE ELLA:
   * ya tienen nombre, local y cuenta de caja, y no hay por qué hacerlas de
   * nuevo. Es lo mismo que `reconectarPorOAuth` hace con el botón.
   */
  reconectarPegandoCredencial(credencial: string, ahora: Date): void {
    if (!this.props.proveedor.seConectaPegandoCredencial()) {
      throw new ProveedorNoSeConectaAsiException(
        this.props.proveedor.nombreVisible,
        'pegando la llave de la máquina',
      );
    }
    this.exigirQueSigaViva();
    this.props.credencial = {
      tipo: 'api_key',
      apiKey: ConexionPos.limpiarCredencialPegada(this.props.proveedor, credencial),
    };
    this.props.estado = EstadoConexionPos.CONECTADA;
    this.props.motivo = null;
    this.props.actualizadaEl = ahora;
  }

  /** La renovación salió bien: el token nuevo reemplaza al viejo. */
  renovar(tokens: TokensOAuth, ahora: Date): void {
    this.exigirQueSigaViva();
    if (this.props.credencial.tipo !== 'oauth') {
      throw new ConexionSinRenovacionException(this.props.proveedor.nombreVisible);
    }
    this.props.credencial = { tipo: 'oauth', ...tokens };
    this.props.estado = EstadoConexionPos.CONECTADA;
    this.props.motivo = null;
    this.props.actualizadaEl = ahora;
  }

  /** El proveedor dijo que el permiso ya no vale y no hay cómo renovarlo. */
  marcarVencida(motivo: string, ahora: Date): void {
    this.exigirQueSigaViva();
    this.props.estado = EstadoConexionPos.VENCIDA;
    this.props.motivo = motivo;
    this.props.actualizadaEl = ahora;
  }

  /** El proveedor rechazó la credencial (401): el dueño tiene que reconectar. */
  marcarConError(motivo: string, ahora: Date): void {
    this.exigirQueSigaViva();
    this.props.estado = EstadoConexionPos.CON_ERROR;
    this.props.motivo = motivo;
    this.props.actualizadaEl = ahora;
  }

  /**
   * Baja lógica. La credencial se BORRA: una conexión que el dueño cortó no
   * tiene por qué seguir guardando con qué cobrarle a sus clientes. Volver a
   * conectar pide la credencial de nuevo. Idempotente.
   */
  desconectar(ahora: Date): void {
    if (this.props.estado.equals(EstadoConexionPos.DESCONECTADA)) {
      return;
    }
    this.props.estado = EstadoConexionPos.DESCONECTADA;
    this.props.credencial = { tipo: 'ninguna' };
    this.props.motivo = null;
    this.props.desconectadaEl = ahora;
    this.props.actualizadaEl = ahora;
  }

  /**
   * ¿Conviene renovar ya? Solo las de OAuth con refresh token, cuando al token
   * le queda `margenMs` o menos (o ya venció). Una conexión desconectada o con
   * error no se renueva: esas esperan al dueño.
   */
  necesitaRenovar(ahora: Date, margenMs: number): boolean {
    const credencial = this.props.credencial;
    if (!this.estaConectada() || credencial.tipo !== 'oauth') {
      return false;
    }
    if (credencial.refreshToken === null || credencial.venceEl === null) {
      return false;
    }
    return credencial.venceEl.getTime() - ahora.getTime() <= margenMs;
  }

  /** El token ya no sirve por fecha, aunque todavía nadie lo haya marcado. */
  vencioEl(ahora: Date): boolean {
    const credencial = this.props.credencial;
    return credencial.tipo === 'oauth' && credencial.venceEl !== null && credencial.venceEl <= ahora;
  }

  /**
   * Lo que ve el dueño en la pantalla. Una conexión cuyo token pasó su fecha se
   * muestra vencida aunque el barrido todavía no la haya marcado: la pantalla
   * no puede decir "conectada" de algo con lo que ya no se puede cobrar.
   */
  estadoVisible(ahora: Date): EstadoConexionPos {
    if (this.estaConectada() && this.vencioEl(ahora)) {
      return EstadoConexionPos.VENCIDA;
    }
    return this.props.estado;
  }

  /**
   * Para cobrar, listar máquinas o probar hace falta una conexión viva. El
   * mensaje dice qué hacer, no qué pasó por dentro.
   */
  exigirConectada(ahora: Date): void {
    const estado = this.estadoVisible(ahora);
    if (!estado.equals(EstadoConexionPos.CONECTADA)) {
      throw new ConexionNoDisponibleException(this.props.proveedor.nombreVisible, estado.codigo, this.props.motivo);
    }
  }

  estaConectada(): boolean {
    return this.props.estado.equals(EstadoConexionPos.CONECTADA);
  }

  estaDesconectada(): boolean {
    return this.props.estado.equals(EstadoConexionPos.DESCONECTADA);
  }

  private exigirQueSigaViva(): void {
    if (this.estaDesconectada()) {
      throw new ConexionNoDisponibleException(this.props.proveedor.nombreVisible, 'desconectada', null);
    }
  }

  get proveedor(): ProveedorPos {
    return this.props.proveedor;
  }

  get estado(): EstadoConexionPos {
    return this.props.estado;
  }

  get credencial(): CredencialPos {
    return this.props.credencial;
  }

  /** El secreto con que se le habla al proveedor (token o API key). */
  get secreto(): string | null {
    return secretoDe(this.props.credencial);
  }

  get cuenta(): string | null {
    return this.props.cuenta;
  }

  get cuentaProveedorId(): string | null {
    return this.props.cuentaProveedorId;
  }

  get motivo(): string | null {
    return this.props.motivo;
  }

  get creadaEl(): Date {
    return this.props.creadaEl;
  }

  get actualizadaEl(): Date {
    return this.props.actualizadaEl;
  }

  get desconectadaEl(): Date | null {
    return this.props.desconectadaEl;
  }

  get version(): number {
    return this.props.version;
  }
}
