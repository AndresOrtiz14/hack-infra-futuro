import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { Cobro } from '../../domain/entities/cobro.entity';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { DatosPagoConMaquina, PagoConMaquina } from '../../domain/value-objects/pago-con-maquina.vo';
import { CobroRepository } from '../../domain/repositories/cobro.repository';
import { SaldoPendienteVentaPort } from '../ports/saldo-pendiente-venta.port';
import { CuentaPorMedioPort } from '../ports/cuenta-por-medio.port';
import { DocumentosDelCobroPort } from '../ports/documentos-del-cobro.port';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import {
  ClaveDeCobroDeOtraVentaException,
  CobroAnuladoException,
  CuentaInactivaException,
  CuentaNoEncontradaException,
  ImputacionExcedePendienteException,
  VentaDelCobroNoEncontradaException,
} from '../../tesoreria.exceptions';

export interface ImputacionInput {
  ventaId: string;
  monto: number;
  /**
   * Saldo pendiente de esa venta, DECLARADO por el que llama.
   *
   * Se usa solo como respaldo: lo que manda es lo que dice el kardex de
   * tesorería (`SaldoPendienteVentaPort`). Antes se creía este número tal como
   * venía, así que un bug del front (o alguien con curl) podía imputar $50.000
   * a una venta de $2.000.
   */
  saldoPendiente: number;
}

export interface RegistrarCobroInput {
  /**
   * Id de ESTE intento de cobro, puesto por el que llama.
   *
   * Dos llamadas con el mismo id son el mismo cobro: la segunda no registra
   * nada y devuelve la primera. Es lo que hace que un reintento por wifi malo
   * no le cobre dos veces al cliente. Lo usa el salón (id derivado del medio
   * y el monto); por HTTP no se expone.
   */
  id?: string;
  /**
   * Clave de ESTE intento de cobro, puesta por el que llama (la pantalla la
   * genera una vez por intento y la reenvía tal cual en el reintento).
   *
   * Hace lo mismo que `id` pero sin pedirle al cliente que invente el id del
   * agregado, y con la base respaldando la regla: un índice único parcial
   * sobre (negocio, clave) hace que dos llamadas con la misma clave dejen UN
   * cobro aunque entren en paralelo — el mecanismo del caso de uso ya existía
   * y hasta tenía test, pero el DTO nunca dejó pasar el dato (whitelist), así
   * que por HTTP el reintento del cajero registraba dos cobros y el cajero
   * cerraba el turno con un faltante que no cometió.
   */
  claveIdempotencia?: string;
  clienteId: string;
  fecha: Date;
  /** Código de medio de pago. */
  medioPago: string;
  /**
   * La cuenta que recibe la plata. OPCIONAL desde C1: si falta, se resuelve
   * desde la configuración de cuenta por medio del local, que es lo que hace
   * que el débito entre a "Transbank por cobrar" y no al cajón. Si viene, se
   * respeta tal cual (retrocompatible con los clientes que ya la mandaban).
   */
  cuentaDestinoId?: string;
  imputaciones: ImputacionInput[];
  /**
   * Lo que informó la máquina integrada al aprobar el cobro. Lo manda SOLO la
   * política del cobro integrado (`pagos`); por HTTP no se expone, así que
   * nadie puede hacer pasar un cobro digitado por uno de la máquina.
   */
  pagoConMaquina?: DatosPagoConMaquina;
  /**
   * Cuándo entró la plata, si no fue recién (30-10-2026). Lo manda SOLO la
   * venta de la caja instalada (`POST /ventas/de-la-caja`), ya corregida por el
   * desfase del reloj de ese computador; por HTTP no se expone, igual que
   * `pagoConMaquina`. Sin esto, la hora del servidor (ver `pagar` abajo).
   */
  pagadoEn?: Date;
}

export interface RegistrarCobroOutput {
  id: string;
  total: number;
  /**
   * En qué quedó el cobro. Viaja en la respuesta para que la pantalla muestre
   * un hecho y no una suposición: el reintento de una clave devuelve el cobro
   * de la primera llamada, y ese cobro pudo cambiar de estado en el medio.
   */
  estado: string;
}

/**
 * Registra un cobro imputado a una o más ventas y lo marca pagado. Publica
 * cobro.registrado (una política acredita luego el saldo de la cuenta destino).
 */
export class RegistrarCobroUseCase {
  constructor(
    private readonly cobros: CobroRepository,
    private readonly publisher: EventPublisher,
    private readonly saldos: SaldoPendienteVentaPort,
    private readonly cuentaPorMedio: CuentaPorMedioPort,
    private readonly cuentas: CuentaRepository,
    private readonly documentos: DocumentosDelCobroPort,
  ) {}

  async execute(input: RegistrarCobroInput): Promise<RegistrarCobroOutput> {
    // ¿Este cobro ya se hizo? Entonces no se hace de nuevo.
    if (input.id !== undefined) {
      const yaRegistrado = await this.cobros.buscarPorId(UniqueEntityId.desde(input.id));
      if (yaRegistrado !== null) {
        return this.respuestaDelPrevio(yaRegistrado, input);
      }
    }
    // La clave se consulta ANTES de validar imputaciones: en el reintento, el
    // cobro original ya consumió el pendiente de la venta, así que validar
    // primero respondería "sobre imputación" a lo que en realidad es el mismo
    // cobro preguntando de nuevo.
    const clave = input.claveIdempotencia?.trim();
    if (clave !== undefined && clave !== '') {
      const yaRegistrado = await this.cobros.buscarPorClave(clave);
      if (yaRegistrado !== null) {
        return this.respuestaDelPrevio(yaRegistrado, input);
      }
    }

    // A QUÉ Y DÓNDE SE COBRA, CONTRA LA BASE (revisión del 28-11). Antes de
    // guardar nada: un cobro "pagado" que apunta a una cuenta ajena o a una
    // venta inventada ya marcó la venta como pagada (o le bajó la deuda a quien
    // se nombró) cuando el buzón descubre que la plata no tiene dónde entrar.
    await this.exigirCuentaYVentasDelNegocio(input);

    // El saldo lo pone el SERVIDOR, no el que llama.
    //
    // La regla de que no se puede imputar de más ya existía en el dominio
    // (RN-09, `ImputacionExcedePendienteException`); lo que fallaba era el
    // DATO con el que se la comprobaba: venía calculado en el navegador, así
    // que mentir en `saldoPendiente` la volvía inofensiva.
    //
    // Las ventas sin cargo registrado no vienen en el mapa: de esas no se
    // puede afirmar nada, y frenar un cobro con la plata ya sobre el mostrador
    // es peor que aceptar lo declarado.
    const pendientes = await this.saldos.pendientePorVenta(
      input.imputaciones.map((i) => i.ventaId),
    );

    // A qué cuenta va: la que mandaron, o la del medio en la configuración del
    // local. Un medio sin cuenta configurada lanza acá, ANTES de tocar nada.
    const cuentaDestinoId =
      input.cuentaDestinoId !== undefined && input.cuentaDestinoId !== ''
        ? UniqueEntityId.desde(input.cuentaDestinoId)
        : await this.cuentaPorMedio.resolver(input.medioPago);
    const cobro = Cobro.crear({
      id: input.id !== undefined ? UniqueEntityId.desde(input.id) : undefined,
      clienteId: UniqueEntityId.desde(input.clienteId),
      fecha: input.fecha,
      medioPago: MedioPago.desdeCodigo(input.medioPago),
      cuentaDestinoId,
      pagoConMaquina: input.pagoConMaquina !== undefined ? PagoConMaquina.crear(input.pagoConMaquina) : null,
    });
    try {
      for (const imputacion of input.imputaciones) {
        cobro.agregarImputacion(
          UniqueEntityId.desde(imputacion.ventaId),
          Money.desdePesos(imputacion.monto),
          // El del servidor si se conoce; si no, el declarado.
          Money.desdePesos(pendientes.get(imputacion.ventaId) ?? imputacion.saldoPendiente),
        );
      }
    } catch (error) {
      // La ventana chica del reintento en paralelo: el original commiteó
      // ENTRE la consulta por clave de arriba y la lectura del pendiente, así
      // que la venta aparece sin saldo. Si la clave ya es de otro cobro, esto
      // no es sobre imputación: es el mismo cobro preguntando de nuevo.
      if (error instanceof ImputacionExcedePendienteException && clave !== undefined && clave !== '') {
        const ganador = await this.cobros.buscarPorClave(clave);
        if (ganador !== null) {
          return this.respuestaDelPrevio(ganador, input);
        }
      }
      throw error;
    }
    // LA HORA DEL PAGO ES LA DEL SERVIDOR, no la del navegador. `input.fecha`
    // sigue siendo la fecha del cobro que el cajero declara (puede registrar
    // uno de ayer), pero `fecha_pago` es el instante en que la plata entró y
    // es EXACTAMENTE la columna con la que el arqueo decide de qué turno es
    // cada cobro. Con la fecha del cliente, una tablet con el reloj atrasado
    // mandaba sus cobros al turno anterior: el cierre de hoy mostraba un
    // faltante y el de ayer un sobrante, sin que nadie pudiera explicarlo. El
    // corte del cierre ya usa la hora del servidor: las dos puntas de la
    // comparación tienen que salir del mismo reloj.
    //
    // La única excepción es `pagadoEn`, y no la puede mandar nadie por HTTP:
    // la pone la venta de la caja instalada, que vende sin internet y sube
    // después. Esa hora NO es la del reloj de la caja tal cual: el servidor
    // ya le corrigió el desfase (hora de la venta + lo que el reloj de la caja
    // está corrido respecto del suyo), así que sigue saliendo del mismo reloj
    // que el corte del cierre. Sin ella, una venta que sube dos horas tarde
    // caía en el turno equivocado.
    cobro.pagar(input.pagadoEn ?? new Date()); // exige al menos una imputación

    if (clave !== undefined && clave !== '') {
      // El repositorio reclama la clave contra el índice único: si otro
      // request del mismo intento ganó (o ya había ganado), devuelve el cobro
      // de ese y ESTE no se guarda ni publica nada.
      const ganador = await this.cobros.guardarNuevoConClave(cobro, clave);
      if (!ganador.id.equals(cobro.id)) {
        return this.respuestaDelPrevio(ganador, input);
      }
    } else {
      await this.cobros.guardar(cobro);
    }
    await this.publisher.publish(cobro.pullDomainEvents());
    return { id: cobro.id.toString(), total: cobro.total().pesos, estado: cobro.estado.codigo };
  }

  /**
   * LA CUENTA ELEGIDA A MANO ES DEL NEGOCIO, Y LAS VENTAS SON DEL CLIENTE.
   *
   * - La cuenta de destino, si viene, tiene que existir, ser de este local o del
   *   negocio (el repositorio filtra igual que el store que mueve la plata) y
   *   estar activa. Sin cuenta, la resuelve el medio y ya es del negocio.
   * - Cada venta imputada tiene que existir y ser del cliente del cobro: si no,
   *   el abono le bajaba la deuda a cualquiera nombrando una venta inventada.
   */
  private async exigirCuentaYVentasDelNegocio(input: RegistrarCobroInput): Promise<void> {
    if (input.cuentaDestinoId !== undefined && input.cuentaDestinoId !== '') {
      const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(input.cuentaDestinoId));
      if (cuenta === null) {
        throw new CuentaNoEncontradaException(input.cuentaDestinoId);
      }
      if (!cuenta.activa) {
        throw new CuentaInactivaException(cuenta.nombre);
      }
    }
    const ventaIds = input.imputaciones.map((i) => i.ventaId);
    const delCliente = await this.documentos.deEseCliente(input.clienteId, ventaIds);
    if (ventaIds.some((id) => !delCliente.has(id.toLowerCase()))) {
      throw new VentaDelCobroNoEncontradaException();
    }
  }

  /**
   * La respuesta del reintento: el cobro que ya estaba, INFORMANDO su estado
   * real (P5).
   *
   * Un cobro ANULADO no se devuelve como éxito. La secuencia es corta pero
   * real: el intento 1 registra con clave K, la respuesta se pierde, un
   * supervisor lo anula desde otra pantalla, y el reintento con K encontraba
   * el cobro anulado y contestaba `{id, total}` con 200. El cajero se quedaba
   * creyendo que el cobro estaba hecho cuando en el sistema estaba anulado y
   * la plata revertida — el peor final posible para una idempotencia, que es
   * responder que sí sobre algo que ya no existe.
   */
  private respuestaDelPrevio(previo: Cobro, input: RegistrarCobroInput): RegistrarCobroOutput {
    if (previo.estado.esAnulado()) {
      throw new CobroAnuladoException(previo.id.toString());
    }
    // La clave dice "es lo mismo que ya mandé", así que tiene que SER lo
    // mismo: las mismas ventas por los mismos montos. Si no, la pantalla se
    // quedó con una clave vieja y contestar con el cobro anterior dejaba la
    // venta nueva emitida con la plata fuera de la caja (auditoría 12-11, C1).
    if (!imputaLoMismo(previo, input)) {
      throw new ClaveDeCobroDeOtraVentaException();
    }
    return { id: previo.id.toString(), total: previo.total().pesos, estado: previo.estado.codigo };
  }
}

/** ¿El cobro que ya estaba imputa las mismas ventas por los mismos montos que este pedido? */
function imputaLoMismo(previo: Cobro, input: RegistrarCobroInput): boolean {
  if (previo.imputaciones.length !== input.imputaciones.length) {
    return false;
  }
  const montoPorVenta = new Map(
    previo.imputaciones.map((imputacion) => [imputacion.ventaId.toString(), imputacion.monto.pesos]),
  );
  return input.imputaciones.every(
    (imputacion) => montoPorVenta.get(UniqueEntityId.desde(imputacion.ventaId).toString()) === Money.desdePesos(imputacion.monto).pesos,
  );
}
