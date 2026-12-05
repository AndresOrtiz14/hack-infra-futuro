import { Injectable, Logger } from '@nestjs/common';
import {
  ConsultaCobroTerminal,
  ProveedorTerminalPort,
  ResultadoDevolucion,
  ResultadoProveedor,
  SolicitudCobroTerminal,
  SolicitudDevolucion,
} from '../../domain/ports/proveedor-terminal.port';
import { TarjetaDelCobro } from '../../domain/value-objects/tarjeta-del-cobro';
import { DevolverEnLaMaquinaException, ProveedorRechazoElEnvioException } from '../../pagos.exceptions';
import { elEnvioQuedoRechazado, traducirMotivoDelProveedor } from '../motivos-del-proveedor';
import { TuuConfig } from './tuu.config';
import { motivoPorCodigoDeTuu } from './tuu-errores';

/**
 * Estados del pago remoto de TUU (developers.tuu.cl/docs/pago-remoto):
 * Pending(0), Sent(1), Canceled(2), Processing(3), Failed(4), Completed(5).
 * Todos los "todavía no" colapsan a 'en_terminal' — para la caja son lo
 * mismo, seguir esperando.
 */
const ESTADOS_TUU: Record<number, ResultadoProveedor['estado']> = {
  0: 'en_terminal',
  1: 'en_terminal',
  2: 'cancelado',
  3: 'en_terminal',
  4: 'rechazado',
  5: 'aprobado',
};

/**
 * Lo que se le dice a la persona cuando TUU no toma el cobro: por el código de
 * error de TUU si viene uno conocido, y si no, por el código HTTP.
 */
function motivoDelEnvioRechazado(status: number, detalle: string): string {
  const porCodigo = motivoPorCodigoDeTuu(detalle);
  if (porCodigo !== null) {
    return porCodigo;
  }
  if (status === 401 || status === 403) {
    return 'TUU no aceptó la llave de la máquina. Revísala en Configuración.';
  }
  if (status === 404) {
    return 'TUU no reconoce esta máquina. Revisa la serie en Configuración.';
  }
  if (status === 429) {
    return 'La máquina recibió otro cobro hace poco. Espera un minuto y vuelve a intentar.';
  }
  return 'TUU no aceptó el cobro. Vuelve a intentar o cobra con la máquina a mano.';
}

/** El primer campo de texto no vacío entre los candidatos. */
function texto(cuerpo: Record<string, unknown>, campos: readonly string[]): string | null {
  for (const campo of campos) {
    const valor = cuerpo[campo];
    if (typeof valor === 'string' && valor.trim() !== '') {
      return valor.trim();
    }
    if (typeof valor === 'number') {
      return String(valor);
    }
  }
  return null;
}

/**
 * Adapter real de `ProveedorTerminalPort` contra el Pago Remoto de TUU:
 * un POST manda el cobro a la máquina (identificada por su serial) y un GET
 * por clave de idempotencia pregunta cómo va. No hay webhook: el que espera
 * hace polling de este GET, cuidando el límite de TUU.
 */
@Injectable()
export class TuuPagoAdapter implements ProveedorTerminalPort {
  private readonly logger = new Logger(TuuPagoAdapter.name);

  constructor(private readonly config: TuuConfig) {}

  get segundosEntreConsultas(): number {
    return this.config.segundosEntreConsultas;
  }

  async enviarCobro(solicitud: SolicitudCobroTerminal): Promise<ResultadoProveedor> {
    const respuesta = await fetch(`${this.config.apiUrl}/RemotePayment/v2/Create`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': this.exigirCredencial(solicitud.credencial),
      },
      body: JSON.stringify({
        idempotencyKey: solicitud.idempotencyKey,
        amount: solicitud.montoPesos,
        device: solicitud.serial,
        // Convención TUU: 1 = crédito, 2 = débito. Sin preferencia no se manda
        // y elige el cliente en la máquina. ⚠️ Confirmar con máquina real (M0-RF8).
        ...(solicitud.medioPago !== null ? { paymentMethod: solicitud.medioPago === 'credito' ? 1 : 2 } : {}),
        ...(solicitud.descripcion !== null ? { description: solicitud.descripcion } : {}),
        // 99 = sin documento tributario en la máquina: la boleta la emite
        // HiGestio. ⚠️ La documentación pública solo muestra 0 y 48; confirmar
        // con máquina real (M0-RF8) — si TUU emitiera su propio comprobante,
        // la venta quedaría registrada dos veces.
        dteType: 99,
        extradata: { sourceName: 'HiGestio' },
      }),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text();
      this.logger.error(`TUU Create (${respuesta.status}): ${detalle}`);
      if (elEnvioQuedoRechazado(respuesta.status)) {
        throw new ProveedorRechazoElEnvioException(motivoDelEnvioRechazado(respuesta.status, detalle));
      }
      // 5xx o 408: no se sabe si TUU lo tomó. El intento queda sin respuesta.
      throw new Error(`TUU no contestó el envío (${respuesta.status})`);
    }
    // El Create aceptado deja el cobro viajando a la máquina; el estado real
    // se sigue por el GET de consulta.
    return { estado: 'en_terminal' };
  }

  async consultarCobro(consulta: ConsultaCobroTerminal): Promise<ResultadoProveedor> {
    // TUU consulta por la clave de idempotencia (no asigna referencia
    // propia). La doc muestra la ruta como `GetPaymentReques/:key` (sin la t
    // final); acá va completa — si la primera prueba real da 404, probar la
    // grafía literal de la doc (M0-RF8).
    const respuesta = await fetch(
      `${this.config.apiUrl}/RemotePayment/v2/GetPaymentRequest/${encodeURIComponent(consulta.idempotencyKey)}`,
      {
        headers: { 'X-API-Key': this.exigirCredencial(consulta.credencial) },
        signal: AbortSignal.timeout(this.config.timeoutMs),
      },
    );

    if (!respuesta.ok) {
      const detalle = await respuesta.text();
      this.logger.error(`TUU GetPaymentRequest (${respuesta.status}): ${detalle}`);
      throw new Error(`TUU no contestó la consulta (${respuesta.status})`);
    }

    const cuerpo = (await respuesta.json()) as Record<string, unknown>;
    const estado = ESTADOS_TUU[this.codigoDeEstado(cuerpo)];
    if (estado === undefined) {
      throw new Error(`TUU devolvió un estado desconocido: ${JSON.stringify(cuerpo)}`);
    }
    if (estado === 'aprobado') {
      const autorizacion = texto(cuerpo, ['authorizationCode', 'authCode', 'authorization_code']);
      return {
        estado,
        tarjeta: this.tarjetaDe(cuerpo),
        ...(autorizacion !== null ? { autorizacion } : {}),
        respuesta: cuerpo,
      };
    }
    if (estado === 'rechazado') {
      const crudo = texto(cuerpo, ['message', 'errorMessage', 'description']);
      if (crudo !== null) {
        this.logger.warn(`TUU rechazó el pago ${consulta.idempotencyKey}: ${crudo}`);
      }
      return { estado, motivoRechazo: traducirMotivoDelProveedor(crudo), respuesta: cuerpo };
    }
    return { estado };
  }

  cancelarCobro(_consulta: ConsultaCobroTerminal): Promise<void> {
    // TUU no documenta una cancelación remota: la máquina limpia el cobro
    // con su propio timeout. La cancelación local del intento es la que vale.
    return Promise.resolve();
  }

  devolver(_solicitud: SolicitudDevolucion): Promise<ResultadoDevolucion> {
    return Promise.reject(
      new DevolverEnLaMaquinaException(
        'TUU no permite devolver desde HiGestio. La devolución se hace en la máquina, solo para pagos con crédito y con la misma tarjeta del cliente.',
      ),
    );
  }

  /**
   * La doc pública no fija el nombre del campo de estado en la respuesta:
   * se aceptan los candidatos razonables y el primero numérico gana. Ajustar
   * al campo real en la primera prueba de integración (M0-RF8).
   */
  private codigoDeEstado(cuerpo: Record<string, unknown>): number {
    for (const campo of ['status', 'state', 'paymentStatus', 'statusCode']) {
      const valor = cuerpo[campo];
      if (typeof valor === 'number') {
        return valor;
      }
    }
    return NaN;
  }

  /** La tarjeta con los nombres de campo candidatos. ⚠️ A confirmar con máquina real (M0-RF8). */
  private tarjetaDe(cuerpo: Record<string, unknown>): TarjetaDelCobro {
    const ultimos = texto(cuerpo, ['last4', 'cardLastDigits', 'lastDigits', 'cardNumber']);
    const metodo = cuerpo['paymentMethod'];
    return {
      marca: texto(cuerpo, ['cardBrand', 'brand', 'cardType']),
      ultimos4: ultimos !== null ? ultimos.replace(/\D/g, '').slice(-4) || null : null,
      tipo: metodo === 1 ? 'credito' : metodo === 2 ? 'debito' : null,
    };
  }

  private exigirCredencial(credencial: string | null): string {
    if (credencial === null) {
      // No debería llegar: el caso de uso exige credencial antes de mandar.
      // Es la red de seguridad del adapter.
      throw new ProveedorRechazoElEnvioException('La máquina no tiene conectada la llave de TUU.');
    }
    return credencial;
  }
}
