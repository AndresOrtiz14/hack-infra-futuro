import { Injectable, Logger } from '@nestjs/common';
import {
  ConsultaCobroTerminal,
  ConsultaMaquina,
  EstadoDeLaMaquina,
  ProveedorTerminalPort,
  ResultadoDevolucion,
  ResultadoProveedor,
  SolicitudCobroTerminal,
  SolicitudDevolucion,
} from '../../domain/ports/proveedor-terminal.port';
import { ClaveMedioPagoPos } from '../../domain/value-objects/medio-pago-pos.vo';
import { TarjetaDelCobro } from '../../domain/value-objects/tarjeta-del-cobro';
import { MaquinaConCobroEncoladoException, ProveedorRechazoElEnvioException } from '../../pagos.exceptions';
import { elEnvioQuedoRechazado, traducirMotivoDelProveedor } from '../motivos-del-proveedor';
import { MercadoPagoConfig } from './mercado-pago.config';

/**
 * Estados de una orden point de la Orders API.
 *
 * - `created` y `at_terminal`: la máquina la tiene o la está por mostrar.
 * - `action_required`: Mercado Pago no sabe cómo terminó y pide mirar la
 *   máquina. Para la caja es "no se sabe" (M1-RF5), no "sigue esperando".
 * - `processed` es plata acreditada.
 * - `refunded` NO es aprobado (P23): la plata ya volvió al cliente. Contarla
 *   como pagada emitía la boleta y anotaba el cobro de una venta que nadie
 *   pagó. Para un cobro que todavía se espera es "no se cobró", con su motivo.
 */
const ESTADOS_MP: Record<string, ResultadoProveedor['estado']> = {
  created: 'en_terminal',
  at_terminal: 'en_terminal',
  action_required: 'sin_respuesta',
  processed: 'aprobado',
  refunded: 'rechazado',
  canceled: 'cancelado',
  expired: 'rechazado',
  failed: 'rechazado',
};

/** Cómo se llama cada marca para la persona (el `payment_method.id` de Mercado Pago). */
const MARCAS: Record<string, string> = {
  visa: 'Visa',
  debvisa: 'Visa',
  master: 'Mastercard',
  debmaster: 'Mastercard',
  maestro: 'Maestro',
  amex: 'American Express',
  diners: 'Diners Club',
  magna: 'Magna',
  redcompra: 'Redcompra',
};

/**
 * CÓMO SE PRESELECCIONA EL MEDIO EN LA MÁQUINA (`config.payment_method.default_type`).
 *
 * Probado en vivo contra Mercado Pago el 30-09-2026: mandarlo devuelve 201 y la
 * máquina abre en el medio que eligió el cajero, un toque menos para el cliente.
 * Lo que NO hace es imponerlo: la máquina igual muestra el menú con tarjeta y
 * efectivo, así que la plata se registra por lo que informa el pago, no por
 * esto. (Mandar el medio dentro del pago, `transactions.payments[0].payment_method`,
 * lo rechaza con 400 `unsupported_properties`: no existe esa puerta.)
 */
const MEDIO_PRESELECCIONADO: Record<ClaveMedioPagoPos, string> = {
  debito: 'debit_card',
  credito: 'credit_card',
};

/** Lo que ve la caja cuando Mercado Pago dice que la orden se devolvió. */
export const MOTIVO_ORDEN_DEVUELTA = 'Mercado Pago informa que este pago se devolvió al cliente: no quedó cobrado.';

interface PagoDeLaOrden {
  id?: string;
  /** El monto del pago, como entero en string ("12500"). */
  amount?: string | number;
  status_detail?: string;
  authorization_code?: string;
  payment_method?: { id?: string; type?: string; last_four_digits?: string };
  card?: { last_four_digits?: string };
}

interface OrdenPoint {
  id?: string;
  /** El id del intento, que se manda al crear la orden. */
  external_reference?: string;
  status?: string;
  status_detail?: string;
  transactions?: {
    payments?: PagoDeLaOrden[];
    refunds?: Array<{ id?: string; status?: string }>;
  };
}

/**
 * ¿El 409 es "la máquina ya tiene un cobro encolado"? Así lo escribe Mercado
 * Pago: `already_queued_order_on_terminal`. Estaba escrito `..._for_terminal`,
 * que no existe, así que el error más común de la operación caía en el mensaje
 * genérico y mandaba a revisar la cuenta y la credencial para nada.
 */
function esOrdenYaEncolada(detalle: string): boolean {
  return detalle.includes('already_queued_order_on_terminal') || detalle.includes('already_queued_order_for_terminal');
}

/** El monto del pago en pesos enteros, o `null` si no viene o no se entiende (no se adivina). */
function pesosDe(monto: string | number | undefined): number | null {
  const n = typeof monto === 'number' ? monto : typeof monto === 'string' && monto.trim() !== '' ? Number(monto) : NaN;
  return Number.isFinite(n) ? Math.round(n) : null;
}

/**
 * Lo que se le dice a la persona cuando Mercado Pago no toma el cobro. La orden
 * ya encolada no llega acá: tiene su propia excepción, con su propio código.
 */
function motivoDelEnvioRechazado(status: number): string {
  if (status === 401 || status === 403) {
    return 'Mercado Pago no aceptó la cuenta conectada. Vuelve a conectarla en Configuración.';
  }
  if (status === 404) {
    return 'Mercado Pago no reconoce esta máquina. Revisa que esté conectada a tu cuenta.';
  }
  if (status === 429) {
    return 'Mercado Pago recibió demasiados cobros seguidos. Espera un momento y vuelve a intentar.';
  }
  return 'Mercado Pago no aceptó el cobro. Vuelve a intentar o cobra con la máquina a mano.';
}

/**
 * Adapter real de `ProveedorTerminalPort` contra Mercado Pago Point vía la
 * Orders API: se crea una orden `type: "point"` apuntada a la terminal
 * (`terminal_id`, en modo PDV) y la máquina la carga sola. A diferencia de
 * TUU, acá el proveedor asigna su propio id (el order id): queda como
 * `referenciaProveedor` del intento y con él se consulta, se cancela y se
 * devuelve.
 *
 * La credencial es el token del comercio. El medio de pago lo elige el
 * CLIENTE en la máquina (la API no lo fija) y vuelve en la tarjeta del pago,
 * donde puede venir EFECTIVO: la máquina siempre le ofrece las dos cosas.
 */
@Injectable()
export class MercadoPagoPointAdapter implements ProveedorTerminalPort {
  private readonly logger = new Logger(MercadoPagoPointAdapter.name);

  constructor(private readonly config: MercadoPagoConfig) {}

  get segundosEntreConsultas(): number {
    return this.config.segundosEntreConsultas;
  }

  async enviarCobro(solicitud: SolicitudCobroTerminal): Promise<ResultadoProveedor> {
    const respuesta = await fetch(`${this.config.apiUrl}/v1/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.exigirCredencial(solicitud.credencial)}`,
        'X-Idempotency-Key': solicitud.idempotencyKey,
      },
      body: JSON.stringify({
        type: 'point',
        external_reference: solicitud.idempotencyKey,
        // EL MONTO VA COMO ENTERO EN STRING ("12500"), y esto ya está confirmado
        // contra una Point real (30-09-2026): la doc muestra strings con
        // decimales ("50.00"), pero el CLP no usa centavos y mandar "1000.00"
        // devuelve 400 `property_value ... does not match pattern`. No lo
        // vuelvas a dudar.
        transactions: { payments: [{ amount: String(solicitud.montoPesos) }] },
        config: {
          point: { terminal_id: solicitud.serial },
          // Solo si la caja eligió: sin preferencia, la máquina abre como quiera.
          ...(solicitud.medioPago !== null
            ? { payment_method: { default_type: MEDIO_PRESELECCIONADO[solicitud.medioPago] } }
            : {}),
        },
        ...(solicitud.descripcion !== null ? { description: solicitud.descripcion } : {}),
      }),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });

    if (!respuesta.ok) {
      const detalle = await respuesta.text();
      this.logger.error(`MP Orders create (${respuesta.status}): ${detalle}`);
      if (elEnvioQuedoRechazado(respuesta.status)) {
        // La orden ya encolada es el rechazo más común de la operación y tiene
        // su propio código, pero se reconoce SOLO cuando el status ya dijo que
        // Mercado Pago no tomó el cobro. Con un 5xx o un 408 la misma frase no
        // alcanza: ahí no se sabe si la orden quedó creada, y darla por
        // rechazada dejaría al cliente pagando en la máquina un cobro que
        // HiGestio ya cerró.
        throw esOrdenYaEncolada(detalle)
          ? new MaquinaConCobroEncoladoException()
          : new ProveedorRechazoElEnvioException(motivoDelEnvioRechazado(respuesta.status));
      }
      // 5xx o 408: no se sabe si la orden quedó creada. El intento queda sin respuesta.
      throw new Error(`Mercado Pago no contestó el envío (${respuesta.status})`);
    }

    const orden = (await respuesta.json()) as OrdenPoint;
    return { estado: 'en_terminal', ...(orden.id !== undefined ? { referenciaProveedor: orden.id } : {}) };
  }

  async consultarCobro(consulta: ConsultaCobroTerminal): Promise<ResultadoProveedor> {
    const orderId = consulta.referenciaProveedor;
    if (orderId === null) {
      // Sin order id no hay a quién preguntarle (el envío nunca llegó a
      // responder): para la caja es "no se sabe".
      return { estado: 'sin_respuesta' };
    }

    const orden = await this.leerOrden(orderId, consulta.credencial);
    // LA ORDEN TIENE QUE SER DE ESTE COBRO (P23). Al crearla se le manda el id
    // del intento como `external_reference`; una orden que dice ser de otro
    // cobro no aprueba este (la misma orden pagaba dos ventas). Si Mercado
    // Pago no lo trae, no hay con qué comparar y vale lo de siempre.
    const deQuien = orden.external_reference;
    if (typeof deQuien === 'string' && deQuien !== '' && deQuien.toLowerCase() !== consulta.idempotencyKey.toLowerCase()) {
      throw new Error(`La orden ${orderId} de Mercado Pago es de otro cobro (${deQuien})`);
    }
    const estado = ESTADOS_MP[orden.status ?? ''];
    if (estado === undefined) {
      throw new Error(`Mercado Pago devolvió un estado desconocido: ${orden.status}`);
    }
    const respuesta = orden as unknown as Record<string, unknown>;
    if (estado === 'aprobado') {
      const pago = orden.transactions?.payments?.[0];
      const autorizacion = pago?.authorization_code;
      const cobrado = pesosDe(pago?.amount);
      return {
        estado,
        referenciaProveedor: orderId,
        tarjeta: this.tarjetaDe(pago),
        ...(typeof autorizacion === 'string' && autorizacion !== '' ? { autorizacion } : {}),
        // Lo compara el dominio con lo que se le pidió a la máquina.
        ...(cobrado !== null ? { montoPesos: cobrado } : {}),
        respuesta,
      };
    }
    if (estado === 'rechazado') {
      if (orden.status === 'refunded') {
        return { estado, motivoRechazo: MOTIVO_ORDEN_DEVUELTA, respuesta };
      }
      const crudo =
        orden.status === 'expired' ? 'expired' : (orden.transactions?.payments?.[0]?.status_detail ?? orden.status_detail);
      return { estado, motivoRechazo: traducirMotivoDelProveedor(crudo), respuesta };
    }
    return { estado };
  }

  async cancelarCobro(consulta: ConsultaCobroTerminal): Promise<void> {
    const orderId = consulta.referenciaProveedor;
    if (orderId === null) {
      return;
    }
    // LO QUE LIBERA LA MÁQUINA ES LA CABECERA. Mercado Pago cancela una orden
    // en `created` sin más, pero para una que ya está en la máquina
    // (`at_terminal`) EXIGE `x-allow-cancelable-status: at_terminal`. Sin ella
    // no cancela nada: la orden se queda encolada en la pantalla del aparato y
    // todo cobro nuevo rebota con `already_queued_order_on_terminal` hasta que
    // alguien la cancela a mano. Con ella contesta 202 y la cola se libera.
    //
    // Después de que la orden pasa a `expired` ya no la cancela nadie y hay que
    // esperar a que el aparato sincronice: por eso se cancela mientras todavía
    // se puede, no cuando ya venció.
    const respuesta = await fetch(`${this.config.apiUrl}/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${this.exigirCredencial(consulta.credencial)}`,
        'x-allow-cancelable-status': 'at_terminal',
      },
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    if (!respuesta.ok) {
      this.logger.warn(`MP Orders cancel (${respuesta.status}): ${await respuesta.text()}`);
    }
  }

  /**
   * Devuelve por API, total o parcial (M5-RF2). ⚠️ A confirmar con una cuenta
   * real (M0-RF8): la ruta de reembolso de órdenes y la forma parcial.
   */
  async devolver(solicitud: SolicitudDevolucion): Promise<ResultadoDevolucion> {
    const orderId = solicitud.referenciaProveedor;
    if (orderId === null) {
      throw new Error('Mercado Pago nunca le asignó una orden a este cobro: no hay nada que devolver por API.');
    }
    let cuerpo: Record<string, unknown> | undefined;
    if (!solicitud.total) {
      const pagoId = (await this.leerOrden(orderId, solicitud.credencial)).transactions?.payments?.[0]?.id;
      if (pagoId === undefined) {
        throw new Error('Mercado Pago no informa el pago de esta orden: no se puede devolver una parte.');
      }
      cuerpo = { transactions: [{ id: pagoId, amount: String(solicitud.montoPesos) }] };
    }
    const respuesta = await fetch(`${this.config.apiUrl}/v1/orders/${encodeURIComponent(orderId)}/refund`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${this.exigirCredencial(solicitud.credencial)}`,
        'X-Idempotency-Key': solicitud.idempotencyKey,
      },
      ...(cuerpo !== undefined ? { body: JSON.stringify(cuerpo) } : {}),
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    if (!respuesta.ok) {
      this.logger.error(`MP Orders refund (${respuesta.status}): ${await respuesta.text()}`);
      throw new Error(`Mercado Pago no aceptó la devolución (${respuesta.status}).`);
    }
    const orden = (await respuesta.json()) as OrdenPoint;
    const devoluciones = orden.transactions?.refunds ?? [];
    const ultima = devoluciones[devoluciones.length - 1];
    return {
      estado: ultima?.status === 'processed' ? 'devuelta' : 'en_proceso',
      ...(ultima?.id !== undefined ? { referenciaDevolucion: ultima.id } : {}),
    };
  }

  /** Si la máquina es del comercio y si está en modo PDV (integrado), según la lista de terminales. */
  async estadoDeLaMaquina(consulta: ConsultaMaquina): Promise<EstadoDeLaMaquina> {
    const porPagina = 50;
    for (let desde = 0; desde < 1_000; desde += porPagina) {
      const respuesta = await fetch(`${this.config.apiUrl}/terminals/v1/list?limit=${porPagina}&offset=${desde}`, {
        headers: { Authorization: `Bearer ${this.exigirCredencial(consulta.credencial)}` },
        signal: AbortSignal.timeout(this.config.timeoutMs),
      });
      if (!respuesta.ok) {
        this.logger.error(`MP terminals list (${respuesta.status}): ${await respuesta.text()}`);
        throw new Error(`Mercado Pago no contestó la lista de máquinas (${respuesta.status}).`);
      }
      const cuerpo = (await respuesta.json()) as { data?: { terminals?: Array<{ id?: string; operating_mode?: string }> } };
      const terminales = cuerpo.data?.terminals ?? [];
      const encontrada = terminales.find((terminal) => terminal.id === consulta.serial);
      if (encontrada !== undefined) {
        const modo = encontrada.operating_mode;
        return { existe: true, modo: modo === 'PDV' ? 'integrado' : modo !== undefined ? 'normal' : null };
      }
      if (terminales.length < porPagina) {
        break;
      }
    }
    return { existe: false, modo: null };
  }

  private async leerOrden(orderId: string, credencial: string | null): Promise<OrdenPoint> {
    const respuesta = await fetch(`${this.config.apiUrl}/v1/orders/${encodeURIComponent(orderId)}`, {
      headers: { Authorization: `Bearer ${this.exigirCredencial(credencial)}` },
      signal: AbortSignal.timeout(this.config.timeoutMs),
    });
    if (!respuesta.ok) {
      this.logger.error(`MP Orders get (${respuesta.status}): ${await respuesta.text()}`);
      throw new Error(`Mercado Pago no contestó la consulta (${respuesta.status})`);
    }
    return (await respuesta.json()) as OrdenPoint;
  }

  /**
   * CON QUÉ PAGÓ EL CLIENTE, SEGÚN LA MÁQUINA. Lo que informa acá manda: es lo
   * que se registra y lo que decide a qué cuenta va la plata.
   *
   * El efectivo NO es un caso raro: la Point siempre le ofrece al cliente
   * elegir entre tarjeta y efectivo y no hay forma de impedirlo por API (solo
   * preseleccionar). Con una Point real, el 30-09-2026, un pago en efectivo
   * volvió como `payment_method: { id: 'cash', type: 'cash' }`, sin tipo de
   * tarjeta: antes eso salía de acá con `tipo: null` y se registraba como
   * débito, con los $2.000 del cajón anotados en la cuenta de la máquina.
   */
  private tarjetaDe(pago: PagoDeLaOrden | undefined): TarjetaDelCobro {
    const metodo = pago?.payment_method;
    if (metodo?.id === 'cash' || metodo?.type === 'cash') {
      // No hubo tarjeta: no se inventa marca ni últimos cuatro.
      return { marca: null, ultimos4: null, tipo: 'efectivo' };
    }
    const ultimos = pago?.card?.last_four_digits ?? metodo?.last_four_digits ?? null;
    const tipo = metodo?.type;
    return {
      marca: metodo?.id !== undefined ? (MARCAS[metodo.id] ?? metodo.id) : null,
      ultimos4: ultimos !== null && /^\d{4}$/.test(ultimos) ? ultimos : null,
      tipo: tipo === 'credit_card' ? 'credito' : tipo === 'debit_card' || tipo === 'prepaid_card' ? 'debito' : null,
    };
  }

  private exigirCredencial(credencial: string | null): string {
    if (credencial === null) {
      // No debería llegar: el caso de uso exige credencial antes de mandar.
      throw new ProveedorRechazoElEnvioException('La máquina no tiene conectada la cuenta de Mercado Pago.');
    }
    return credencial;
  }
}
