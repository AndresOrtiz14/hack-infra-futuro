import { ValueObject } from '@shared/domain/value-object';
import { ProveedorPosDesconocidoException } from '../../pagos.exceptions';

export type ClaveProveedorPos = 'tuu' | 'mercadopago' | 'simulado' | 'getnet' | 'transbank';

/**
 * CÓMO SE CONECTA LA CUENTA DEL NEGOCIO.
 *
 * - `boton`: el viaje de OAuth. El dueño aprieta, autoriza en el proveedor y
 *   vuelve; el token se renueva solo.
 * - `credencial`: el dueño pega la credencial de SU cuenta (la API key de TUU,
 *   el Access Token de producción de Mercado Pago). No se renueva sola: si la
 *   regeneran, hay que pegarla de nuevo.
 * - `red_del_local`: Getnet en modo integrado, que se habla por el wifi del
 *   local a través del agente instalado en el computador de la caja
 *   (29-10-2026, traído del restaurant). No hay cuenta que conectar: se
 *   conecta de un toque y cada máquina se agrega con su IP.
 * - `cable_del_local`: Transbank POS Integrado, por el cable al computador del
 *   agente. Igual que la anterior, y cada máquina se agrega con su puerto (COM3).
 */
export type FormaDeConectar = 'boton' | 'credencial' | 'red_del_local' | 'cable_del_local';

interface ProveedorPosProps {
  clave: ClaveProveedorPos;
}

/**
 * De qué formas se puede conectar cada proveedor.
 *
 * Mercado Pago tiene las dos a propósito: el botón necesita que la aplicación
 * de HiGestio esté habilitada como Marketplace en Mercado Pago, y mientras eso
 * no esté, pegar el Access Token de la cuenta es la única puerta que le queda
 * al dueño. TUU nunca tuvo botón. La máquina simulada solo tiene el botón: es
 * la que prueba el viaje de OAuth en la demo.
 */
const FORMAS_DE_CONECTAR: Record<ClaveProveedorPos, FormaDeConectar[]> = {
  tuu: ['credencial'],
  mercadopago: ['boton', 'credencial'],
  simulado: ['boton'],
  getnet: ['red_del_local'],
  transbank: ['cable_del_local'],
};

/**
 * Marca de la terminal POS. Es la clave con la que el módulo elige QUÉ
 * adaptador habla con la máquina (plan multi-proveedor: TUU primero, después
 * Mercado Pago Point, Transbank, etc. — cada marca nueva es una clave acá y
 * un adaptador en infraestructura, el resto del módulo no cambia).
 *
 * 'simulado' es la máquina de mentira de la demo: aprueba todo sin hardware,
 * igual que el modo simulado del módulo fiscal.
 */
export class ProveedorPos extends ValueObject<ProveedorPosProps> {
  static readonly TUU = new ProveedorPos({ clave: 'tuu' });
  static readonly MERCADO_PAGO = new ProveedorPos({ clave: 'mercadopago' });
  static readonly SIMULADO = new ProveedorPos({ clave: 'simulado' });
  static readonly GETNET = new ProveedorPos({ clave: 'getnet' });
  static readonly TRANSBANK = new ProveedorPos({ clave: 'transbank' });

  private constructor(props: ProveedorPosProps) {
    super(props);
  }

  static desdeClave(clave: string): ProveedorPos {
    if (clave === 'tuu') {
      return ProveedorPos.TUU;
    }
    if (clave === 'mercadopago') {
      return ProveedorPos.MERCADO_PAGO;
    }
    if (clave === 'simulado') {
      return ProveedorPos.SIMULADO;
    }
    if (clave === 'getnet') {
      return ProveedorPos.GETNET;
    }
    if (clave === 'transbank') {
      return ProveedorPos.TRANSBANK;
    }
    throw new ProveedorPosDesconocidoException(clave);
  }

  get clave(): ClaveProveedorPos {
    return this.props.clave;
  }

  /** Cómo lo nombra el dueño, en los mensajes y en la cuenta de caja. */
  get nombreVisible(): string {
    const nombres: Record<ClaveProveedorPos, string> = {
      tuu: 'TUU',
      mercadopago: 'Mercado Pago',
      simulado: 'la máquina simulada',
      getnet: 'Getnet',
      transbank: 'Transbank',
    };
    return nombres[this.props.clave];
  }

  /**
   * La cuenta de caja donde entra lo que cobra la máquina (M3-RF2). Es una por
   * proveedor y por local: Mercado Pago y TUU no abonan como Transbank, así que
   * su plata no se mezcla con la de la máquina a mano.
   */
  get nombreDeLaCuentaPorCobrar(): string {
    const nombres: Record<ClaveProveedorPos, string> = {
      tuu: 'TUU por cobrar',
      mercadopago: 'Mercado Pago por cobrar',
      simulado: 'Máquina simulada por cobrar',
      getnet: 'Getnet por cobrar',
      transbank: 'Transbank por cobrar',
    };
    return nombres[this.props.clave];
  }

  /** De dónde se copia la credencial, para decírselo en los mensajes de error. */
  get dondeSeCopiaLaCredencial(): string {
    const lugares: Record<ClaveProveedorPos, string> = {
      tuu: 'tu Espacio de trabajo de TUU',
      mercadopago: 'las Credenciales de producción de tu cuenta de Mercado Pago',
      simulado: 'la demo',
      getnet: 'la red del local',
      transbank: 'el computador del local',
    };
    return lugares[this.props.clave];
  }

  /**
   * ¿SE LE OFRECE AL DUEÑO CONECTAR UNO NUEVO? Getnet y Transbank no, hasta
   * probarlos con una máquina real (revisión del 28-11, #22 de la lista del
   * 29-11): las cabeceras de higestio.com no dejan que la página le hable al
   * agente del computador, y el programa de escritorio solo abre la caja
   * instalada. Un cliente que los conectara no podría cobrar. Lo que ya está
   * conectado con ellos sigue tal cual: solo no se ofrecen para uno nuevo.
   */
  seOfreceParaConectar(): boolean {
    return this.props.clave !== 'getnet' && this.props.clave !== 'transbank';
  }

  /** Todas las formas de conectar este proveedor, para que la pantalla ofrezca las que hay. */
  formasDeConectar(): FormaDeConectar[] {
    return [...FORMAS_DE_CONECTAR[this.props.clave]];
  }

  /** Mercado Pago (y su simulado) se conectan con un botón; TUU no. */
  seConectaPorOAuth(): boolean {
    return FORMAS_DE_CONECTAR[this.props.clave].includes('boton');
  }

  /**
   * TUU y Mercado Pago aceptan que el dueño pegue la credencial de su cuenta,
   * una sola vez por negocio: sirve para todas sus máquinas.
   */
  seConectaPegandoCredencial(): boolean {
    return FORMAS_DE_CONECTAR[this.props.clave].includes('credencial');
  }

  /**
   * ¿Se puede saber si la credencial sirve ANTES de guardarla? En Mercado Pago
   * sí: con el token se le piden las máquinas de la cuenta. TUU no tiene cómo
   * validar su API key sin mandar un cobro de verdad, así que ahí la que avisa
   * es la prueba del paso 3.
   */
  sePuedeComprobarLaCredencial(): boolean {
    return this.props.clave === 'mercadopago';
  }

  /**
   * Se conecta sin credencial ni viaje al proveedor: Getnet y Transbank, que se
   * hablan por el agente del local. Sus máquinas no esperan credencial.
   */
  seConectaDeUnToque(): boolean {
    return this.cobraPorElAgente();
  }

  /** Sus máquinas necesitan la credencial de la cuenta para cobrar. La simulada vieja tampoco la tiene. */
  necesitaCredencial(): boolean {
    return !this.seConectaDeUnToque() && this.props.clave !== 'simulado';
  }

  /**
   * La máquina se habla desde el local, por el agente: el servidor no llega a
   * ella y cree solo lo que el agente firma (29-10-2026).
   */
  cobraPorElAgente(): boolean {
    return FORMAS_DE_CONECTAR[this.props.clave].some(
      (forma) => forma === 'red_del_local' || forma === 'cable_del_local',
    );
  }

  /** Transbank va por el cable del computador del agente: la máquina se agrega con su puerto, no con una IP. */
  vaPorCable(): boolean {
    return FORMAS_DE_CONECTAR[this.props.clave].includes('cable_del_local');
  }

  /** Mercado Pago y la simulada listan las máquinas de la cuenta; TUU, Getnet y Transbank se agregan a mano. */
  sePuedenListarLasMaquinas(): boolean {
    return this.props.clave === 'mercadopago' || this.props.clave === 'simulado';
  }

  override toString(): string {
    return this.clave;
  }
}
