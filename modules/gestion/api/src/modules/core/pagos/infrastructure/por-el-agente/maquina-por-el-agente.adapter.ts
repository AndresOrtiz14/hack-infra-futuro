import {
  ConsultaCobroTerminal,
  ProveedorTerminalPort,
  ResultadoDevolucion,
  ResultadoProveedor,
} from '../../domain/ports/proveedor-terminal.port';
import { ConstanciaDelAgenteRepository } from '../../domain/repositories/constancia-del-agente.repository';
import { ConstanciaDelAgente } from '../../application/ports/constancias-del-agente.port';
import {
  MedioInformadoPorLaMaquina,
  TarjetaDelCobro,
} from '../../domain/value-objects/tarjeta-del-cobro';
import { DevolverEnLaMaquinaException } from '../../pagos.exceptions';

/**
 * Las marcas que informa la máquina: las abreviaturas de Getnet (anexo del manual 1.11), que
 * son las mismas que usa Transbank en el POS Integrado.
 */
const MARCAS: Record<string, string> = {
  VI: 'Visa',
  MC: 'Mastercard',
  AX: 'American Express',
  DC: 'Diners',
  DB: 'Redcompra',
  CA: 'Cabal',
  CR: 'Credencial',
  TP: 'Presto',
  MG: 'Magna',
  TM: 'Más Cencosud',
  RP: 'Ripley',
  EX: 'Extra',
  TC: 'CMR',
};

/** Cómo dice la persona por qué no se pagó, según el código de la máquina. */
export type MotivosDelRechazo = (codigo: number) => string | null;

const PRUEBA_OTRA = 'Prueba con otra tarjeta.';

/** El ResponseCode de Getnet (manual 1.11), en palabras de la persona. */
export const MOTIVOS_GETNET: MotivosDelRechazo = (codigo) => {
  switch (codigo) {
    case 13:
    case 51:
    case 61:
      return `La tarjeta no tiene saldo o cupo suficiente. ${PRUEBA_OTRA}`;
    case 14:
    case 41:
    case 43:
    case 46:
    case 54:
      return `La tarjeta no sirve: está vencida, bloqueada o no es válida. ${PRUEBA_OTRA}`;
    case 55:
      return 'La clave de la tarjeta no es correcta. Intenta de nuevo.';
    case 12:
    case 57:
    case 58:
      return 'El banco no permite este pago con esa tarjeta. Prueba con otra.';
    case 19:
      return 'La máquina pidió repetir el pago. Intenta de nuevo.';
    default:
      return null;
  }
};

/** El código de respuesta de Transbank POS Integrado (SDK oficial), en palabras de la persona. */
export const MOTIVOS_TRANSBANK: MotivosDelRechazo = (codigo) => {
  switch (codigo) {
    case 1:
    case 93:
      return `El banco rechazó el pago. ${PRUEBA_OTRA}`;
    case 2:
    case 3:
    case 22:
      return 'La máquina no pudo hablar con el banco. Intenta de nuevo en un momento.';
    case 6:
    case 20:
      return `La máquina no acepta esa tarjeta. ${PRUEBA_OTRA}`;
    case 9:
      return 'La máquina no pudo leer la tarjeta. Intenta de nuevo.';
    case 10:
    case 72:
      return 'El monto es menor al que acepta la máquina.';
    case 13:
    case 67:
    case 74:
    case 76:
    case 77:
      return 'La máquina pide hacer el cierre del día antes de seguir cobrando.';
    case 24:
      return 'La máquina se quedó sin papel.';
    case 26:
    case 27:
      return 'La máquina pide cargar las llaves o actualizarse. Llama a Transbank.';
    case 60:
    case 88:
      return 'Hubo un problema con las cuotas. Intenta de nuevo.';
    default:
      return null;
  }
};

/** Por qué no se pagó: lo de la marca, o lo que ya escribió el agente si la máquina no contestó. */
function motivoDelRechazo(constancia: ConstanciaDelAgente, motivos: MotivosDelRechazo): string {
  // -1: la máquina no llegó a contestar, y el agente ya lo escribió para la persona.
  if (constancia.codigo === -1) return constancia.mensaje;
  return (
    motivos(constancia.codigo) ??
    'La máquina rechazó el pago. Prueba con otra tarjeta o intenta de nuevo.'
  );
}

/**
 * El tipo que informa la máquina ("CR" crédito, "DB" débito), y
 * Redcompra siempre es débito. Las tarjetas de alimentación (Pluxee, Edenred)
 * no están documentadas: quedan sin tipo y la caja usa lo que eligió quien
 * cobró, hasta ver qué manda una máquina de verdad.
 */
function tipoDeTarjeta(constancia: ConstanciaDelAgente): MedioInformadoPorLaMaquina | null {
  if (constancia.marca === 'DB' || constancia.tipoTarjeta === 'DB') return 'debito';
  if (constancia.tipoTarjeta === 'CR') return 'credito';
  return null;
}

export function resultadoDeLaConstancia(
  constancia: ConstanciaDelAgente,
  motivos: MotivosDelRechazo = MOTIVOS_GETNET,
): ResultadoProveedor {
  const respuesta = { ...constancia } as Record<string, unknown>;
  switch (constancia.estado) {
    case 'aprobado': {
      const tarjeta: TarjetaDelCobro = {
        marca: (constancia.marca && MARCAS[constancia.marca]) || null,
        ultimos4:
          constancia.ultimos4 && /^\d{4}$/.test(constancia.ultimos4) ? constancia.ultimos4 : null,
        tipo: tipoDeTarjeta(constancia),
      };
      return {
        estado: 'aprobado',
        referenciaProveedor: constancia.operacion || undefined,
        autorizacion: constancia.autorizacion || undefined,
        tarjeta,
        // Si no es lo que se le pidió, el dominio no completa la venta y lo deja en la bandeja.
        montoPesos: constancia.monto,
        respuesta,
      };
    }
    case 'rechazado':
      return {
        estado: 'rechazado',
        motivoRechazo: motivoDelRechazo(constancia, motivos),
        respuesta,
      };
    case 'cancelado':
      return { estado: 'cancelado', respuesta };
    default:
      return { estado: 'sin_respuesta' };
  }
}

/**
 * LA MÁQUINA QUE COBRA POR EL AGENTE DEL LOCAL: Getnet por el wifi (28-10-2026)
 * y Transbank por el cable del computador (29-10-2026).
 *
 * El servidor no le habla a la máquina: la pantalla le pide el cobro al agente
 * del local y le trae al servidor la constancia que el agente firma al
 * terminar. Este adaptador solo lee esas constancias, ya revisadas. Una
 * instancia por marca: cambian los motivos del rechazo y qué hacer para
 * devolver.
 *
 * - Mandar no sale a la red: el cobro queda `sin_respuesta` hasta que llegue
 *   la constancia. No `en_terminal`, porque el servidor no tiene cómo
 *   saberlo; así, si el agente nunca lo recibió, el cobro se puede cancelar.
 * - Cancelar en la máquina lo hace la pantalla con el agente. Acá no hay nada
 *   que hacer.
 * - Devolver no se puede desde el servidor, que no llega a la máquina: se hace
 *   en ella.
 */
export class MaquinaPorElAgenteAdapter extends ProveedorTerminalPort {
  /** Se lee de la base, no de un proveedor: se puede preguntar siempre. */
  readonly segundosEntreConsultas = 0;

  constructor(
    private readonly constancias: ConstanciaDelAgenteRepository,
    private readonly leer: (firmado: string) => ConstanciaDelAgente | null,
    private readonly motivos: MotivosDelRechazo,
    /** Qué hacer en la máquina para devolver, dicho para la persona. */
    private readonly comoDevolver: string,
  ) {
    super();
  }

  enviarCobro(): Promise<ResultadoProveedor> {
    return Promise.resolve({ estado: 'sin_respuesta' });
  }

  async consultarCobro(consulta: ConsultaCobroTerminal): Promise<ResultadoProveedor> {
    const guardada = await this.constancias.deIntento(consulta.idempotencyKey);
    const constancia = guardada !== null ? this.leer(guardada.firmado) : null;
    return constancia !== null
      ? resultadoDeLaConstancia(constancia, this.motivos)
      : { estado: 'sin_respuesta' };
  }

  cancelarCobro(): Promise<void> {
    return Promise.resolve();
  }

  devolver(): Promise<ResultadoDevolucion> {
    return Promise.reject(new DevolverEnLaMaquinaException(this.comoDevolver));
  }
}

/** Qué hacer para devolver en cada máquina. */
export const DEVOLVER_EN_GETNET =
  'Getnet no devuelve desde el sistema: anula el pago en la máquina, con el número de operación del comprobante.';
export const DEVOLVER_EN_TRANSBANK =
  'Transbank no devuelve desde el sistema: anula el pago en la máquina, con el número de operación del comprobante.';
