/**
 * LO QUE FIRMA EL AGENTE CUANDO TERMINA UN COBRO (28-10-2026).
 *
 * La máquina Getnet en modo integrado solo se deja hablar desde la red del
 * local: el servidor no llega a ella. La pantalla le pide el cobro al agente,
 * y el agente, al terminar, firma esto con una llave Ed25519 que nunca sale de
 * él. La pantalla lo trae tal cual. Es lo único que el servidor cree sobre
 * cómo terminó: un "aprobado" que no venga firmado por el agente del local no
 * aprueba nada, aunque lo mande una pantalla con sesión.
 */
export interface ConstanciaDelAgente {
  v: number;
  /** El id del intento: una constancia de otro cobro no sirve para este. */
  idCobro: string;
  agente: string;
  /** `dudoso` = la máquina no supo decir cómo terminó: no resuelve nada. */
  estado: 'aprobado' | 'rechazado' | 'cancelado' | 'dudoso';
  /** Lo que la máquina dice haber cobrado. */
  monto: number;
  boleta: string;
  /** El ResponseCode de Getnet; -1 si la máquina no llegó a contestar. */
  codigo: number;
  mensaje: string;
  autorizacion?: string;
  operacion?: string;
  terminal?: string;
  ultimos4?: string;
  /** CardType de Getnet ("CR", "DB"). */
  tipoTarjeta?: string;
  /** CardBrand de Getnet ("VI", "MC", "DB" = Redcompra). */
  marca?: string;
  cuotas?: number;
  propina?: number;
  cuando: string;
}

/** Revisa la firma de una constancia. Devuelve lo firmado si calza, o `null`. */
export abstract class RevisorDeConstancias {
  abstract revisar(
    firmado: string,
    firma: string,
    llavePublica: string,
  ): ConstanciaDelAgente | null;
}

/** La llave pública de cobros del agente de ese local, o `null` si nadie la registró. */
export abstract class LlaveDelAgentePort {
  abstract delLocal(sucursalId: string): Promise<string | null>;
}
