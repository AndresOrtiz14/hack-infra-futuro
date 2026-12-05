import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { ClaveIncorrectaException, ErrorDeTesoreria, PagoACompaniaPideClaveException } from '../../tesoreria.exceptions';
import {
  OperacionDeServicioInvalidaException,
  ServicioDeTerceros,
  TipoComision,
} from '../../domain/entities/servicio-de-terceros.entity';
import { ConfirmacionDeIdentidadPort } from '../ports/confirmacion-de-identidad.port';
import { OperacionDeServicio } from '../../domain/entities/operacion-de-servicio.entity';
import {
  OperacionDeServicioRepository,
  ServicioDeTercerosRepository,
} from '../../domain/repositories/servicio-de-terceros.repository';
import { AplicarMovimientoCuentaUseCase } from '../cuenta/aplicar-movimiento-cuenta.use-case';

export class ServicioNoEncontradoException extends ErrorDeTesoreria {
  readonly code = 'SERVICIO_NO_ENCONTRADO';

  constructor(id: string) {
    super(`No encontramos ese servicio. Puede que se haya borrado o que la pantalla esté desactualizada.`);
  }
}

export class CrearServicioDeTercerosUseCase {
  constructor(private readonly servicios: ServicioDeTercerosRepository) {}

  async execute(input: {
    nombre: string;
    tipoComision: TipoComision;
    valor: number;
  }): Promise<{ id: string }> {
    const servicio = ServicioDeTerceros.crear(input);
    await this.servicios.guardar(servicio);
    return { id: servicio.id.toString() };
  }
}

export class ListarServiciosDeTercerosUseCase {
  constructor(private readonly servicios: ServicioDeTercerosRepository) {}

  async execute(): Promise<
    Array<{ id: string; nombre: string; tipoComision: TipoComision; valor: number; activo: boolean }>
  > {
    return (await this.servicios.listar()).map((s) => ({
      id: s.id.toString(),
      nombre: s.nombre,
      tipoComision: s.tipoComision,
      valor: s.valor,
      activo: s.activo,
    }));
  }
}

export class CambiarEstadoServicioUseCase {
  constructor(private readonly servicios: ServicioDeTercerosRepository) {}

  async execute(input: { id: string; activo: boolean }): Promise<void> {
    const servicio = await this.servicios.buscarPorId(UniqueEntityId.desde(input.id));
    if (servicio === null) {
      throw new ServicioNoEncontradoException(input.id);
    }
    if (input.activo) servicio.activar();
    else servicio.desactivar();
    await this.servicios.guardar(servicio);
  }
}

/**
 * UNA recarga, UN pago de cuenta.
 *
 * Entra a la caja TODO lo que el cliente dejó, porque eso es lo que hay en el
 * cajón y el arqueo lo tiene que encontrar. Lo que NO pasa es que se registre
 * una venta: no la hubo, y emitir una le declararía al SII IVA por plata que no
 * es del negocio.
 *
 * La comisión no mueve plata aparte: ya está adentro de lo que entró. Se guarda
 * para poder contestar las dos preguntas del comerciante: cuánto gané con esto
 * en el mes, y cuánto de lo que tengo en el cajón no es mío.
 */
export class RegistrarOperacionDeServicioUseCase {
  constructor(
    private readonly servicios: ServicioDeTercerosRepository,
    private readonly operaciones: OperacionDeServicioRepository,
    private readonly movimiento: AplicarMovimientoCuentaUseCase,
  ) {}

  async execute(input: {
    servicioId: string;
    recibido: number;
    /** Se puede corregir a mano: la compañía a veces paga distinto. */
    comision?: number;
    referencia?: string | null;
    cuentaId: string;
    medioPago: string;
    /**
     * Id derivado de la clave del intento. Con él, el reintento cuando se corta
     * la señal es la MISMA operación: la plata no entra dos veces (el
     * movimiento es idempotente por `servicio:{id}`) y el detalle no se
     * reescribe (ver abajo).
     */
    id?: string;
  }): Promise<{ id: string; comision: number; aRendir: number }> {
    const servicio = await this.servicios.buscarPorId(UniqueEntityId.desde(input.servicioId));
    if (servicio === null) {
      throw new ServicioNoEncontradoException(input.servicioId);
    }

    // EL REINTENTO DEVUELVE LO QUE YA QUEDÓ, NO LO REESCRIBE (Caja #12). Antes
    // se armaba la operación de nuevo y se guardaba la fila entera: una recarga
    // anulada volvía a figurar vigente (inflando el "a rendir" con plata que ya
    // había salido del cajón), y un reintento con otro monto dejaba el detalle
    // diciendo una cosa y la caja otra.
    if (input.id !== undefined) {
      const yaAnotada = await this.operaciones.buscarPorId(UniqueEntityId.desde(input.id));
      if (yaAnotada !== null) {
        if (!yaAnotada.vigente) {
          throw new OperacionDeServicioInvalidaException(
            'Esa recarga ya se había anotado y después se anuló. Si el cliente la vuelve a hacer, anótala como una nueva.',
          );
        }
        return { id: yaAnotada.id.toString(), comision: yaAnotada.comision, aRendir: yaAnotada.aRendir };
      }
    }

    const operacion = OperacionDeServicio.registrar({
      servicioId: input.servicioId,
      nombreServicio: servicio.nombre,
      recibido: input.recibido,
      comision: input.comision ?? servicio.comisionPara(input.recibido),
      referencia: input.referencia ?? null,
      cuentaId: input.cuentaId,
      medioPago: input.medioPago,
    }, input.id ? UniqueEntityId.desde(input.id) : undefined);

    // Primero la plata, después el detalle: si algo falla en el medio, es mejor
    // una entrada de caja sin su detalle —que se ve y se corrige— que un
    // detalle sin la plata, que deja el arqueo descuadrado sin explicación.
    await this.movimiento.execute({
      cuentaId: input.cuentaId,
      delta: operacion.recibido,
      concepto: `${servicio.nombre}${operacion.referencia === null ? '' : ` · ${operacion.referencia}`}`,
      medioPago: input.medioPago,
      // Si el wifi hace reintentar, la plata no entra dos veces.
      referenciaId: `servicio:${operacion.id.toString()}`,
    });
    await this.operaciones.guardar(operacion);

    return {
      id: operacion.id.toString(),
      comision: operacion.comision,
      aRendir: operacion.aRendir,
    };
  }
}

export interface ResumenDeServicios {
  /** Todo lo que pasó por la caja por estos servicios. */
  recibido: number;
  /** Lo único que ganó el negocio. */
  comision: number;
  /** Lo que hay en el cajón y no es suyo: hay que rendirlo. */
  aRendir: number;
  detalle: Array<{
    id: string;
    servicio: string;
    recibido: number;
    comision: number;
    referencia: string | null;
    fecha: string;
    /** `true` si se anuló por estar mal anotada: se muestra, pero no suma. */
    anulada?: boolean;
    motivoAnulacion?: string | null;
  }>;
}

/**
 * CUÁNTO GANÉ Y CUÁNTO TENGO QUE RENDIR.
 *
 * Son las dos preguntas del comerciante, y las dos eran imposibles de contestar
 * mientras esto se cargaba como venta: la comisión quedaba mezclada con el
 * margen de la mercadería, y la plata de la compañía figuraba como facturación
 * propia.
 */
export class ResumenDeServiciosUseCase {
  constructor(private readonly operaciones: OperacionDeServicioRepository) {}

  async execute(input: { desde: Date; hasta: Date }): Promise<ResumenDeServicios> {
    const operaciones = await this.operaciones.listarEntre(input.desde, input.hasta);
    // Las anuladas se ven en el detalle (para saber qué pasó) pero no suman:
    // esa plata ya salió del cajón con su movimiento al revés.
    const vigentes = operaciones.filter((o) => o.vigente);
    return {
      recibido: vigentes.reduce((suma, o) => suma + o.recibido, 0),
      comision: vigentes.reduce((suma, o) => suma + o.comision, 0),
      aRendir: vigentes.reduce((suma, o) => suma + o.aRendir, 0),
      detalle: operaciones.map((o) => ({
        id: o.id.toString(),
        servicio: o.nombreServicio,
        recibido: o.recibido,
        comision: o.comision,
        referencia: o.referencia,
        fecha: o.fecha.toISOString(),
        anulada: !o.vigente,
        motivoAnulacion: o.motivoAnulacion,
      })),
    };
  }
}

/** Corrige la comisión (o el nombre) de un servicio sin darlo de baja. */
export class CorregirServicioUseCase {
  constructor(private readonly servicios: ServicioDeTercerosRepository) {}

  async execute(input: {
    id: string;
    nombre?: string;
    tipoComision?: TipoComision;
    valor?: number;
  }): Promise<void> {
    const servicio = await this.servicios.buscarPorId(UniqueEntityId.desde(input.id));
    if (servicio === null) {
      throw new ServicioNoEncontradoException(input.id);
    }
    servicio.corregir(input);
    await this.servicios.guardar(servicio);
  }
}

/**
 * ANULA UNA RECARGA MAL ANOTADA, con la clave de un administrador.
 *
 * La plata sale del cajón con un movimiento al revés (idempotente por su
 * referencia: el reintento no la saca dos veces) y la operación queda a la
 * vista como anulada, con su motivo. La bitácora la anota desde el endpoint.
 */
export class AnularOperacionDeServicioUseCase {
  constructor(
    private readonly operaciones: OperacionDeServicioRepository,
    private readonly movimiento: AplicarMovimientoCuentaUseCase,
    private readonly confirmacion: ConfirmacionDeIdentidadPort,
  ) {}

  async execute(input: {
    operacionId: string;
    motivo: string;
    clave: string;
  }): Promise<{ servicio: string; recibido: number; motivo: string }> {
    const operacion = await this.operaciones.buscarPorId(UniqueEntityId.desde(input.operacionId));
    if (operacion === null) {
      throw new OperacionDeServicioInvalidaException(
        'No encontramos esa operación. Actualiza la pantalla para ver cómo quedó.',
      );
    }
    // Lo que no depende de la clave va primero: así no se gasta un intento.
    operacion.anular(input.motivo, new Date());
    if (!(await this.confirmacion.confirmar(input.clave))) {
      throw new ClaveIncorrectaException();
    }
    await this.movimiento.execute({
      cuentaId: operacion.cuentaId.toString(),
      delta: -operacion.recibido,
      concepto: `Anula ${operacion.nombreServicio}: ${operacion.motivoAnulacion ?? ''}`,
      medioPago: operacion.medioPago,
      referenciaId: `servicio-anulado:${operacion.id.toString()}`,
    });
    await this.operaciones.guardar(operacion);
    return {
      servicio: operacion.nombreServicio,
      recibido: operacion.recibido,
      motivo: operacion.motivoAnulacion ?? '',
    };
  }
}

export interface SaldoConCompania {
  servicioId: string;
  nombre: string;
  /** Todo lo cobrado para la compañía, desde siempre (sin lo anulado). */
  aRendir: number;
  /** Lo que ya se le pagó. */
  rendido: number;
  /** Lo que se le debe hoy. */
  saldo: number;
}

/**
 * CUÁNTO LE DEBO A CADA COMPAÑÍA, hoy y no solo en el período.
 *
 * El resumen del mes decía cuánto se cobró para rendir en esas fechas, pero no
 * cuánto quedaba debiendo: lo del mes pasado que no se pagó desaparecía de la
 * vista. Esto suma todo lo cobrado y le resta lo pagado.
 */
export class SaldosConCompaniasUseCase {
  constructor(
    private readonly servicios: ServicioDeTercerosRepository,
    private readonly operaciones: OperacionDeServicioRepository,
  ) {}

  async execute(): Promise<SaldoConCompania[]> {
    const [servicios, saldos] = await Promise.all([
      this.servicios.listar(),
      this.operaciones.saldosPorServicio(),
    ]);
    const porServicio = new Map(saldos.map((s) => [s.servicioId, s]));
    return servicios
      .map((s) => {
        const saldo = porServicio.get(s.id.toString());
        const aRendir = saldo?.aRendir ?? 0;
        const rendido = saldo?.rendido ?? 0;
        return { servicioId: s.id.toString(), nombre: s.nombre, aRendir, rendido, saldo: aRendir - rendido };
      })
      .filter((s) => s.aRendir !== 0 || s.rendido !== 0);
  }
}

/**
 * "LE PAGUÉ A LA COMPAÑÍA": la plata sale de la cuenta y baja lo que se le debe.
 *
 * Con la clave del intento, el reintento por señal cortada es el mismo pago:
 * ni la plata sale dos veces (movimiento idempotente) ni se anota dos veces.
 *
 * TOPE EN LO QUE SE LE DEBE (P9). Antes, con solo el permiso de recargas, se
 * anotaba un pago por el monto que fuera y desde la cuenta que fuera: un pago
 * inventado de $60.000 a Entel bajaba lo que el cierre espera en el cajón y
 * cuadraba con los billetes en el bolsillo. Ahora pagar hasta lo que se le debe
 * a esa compañía en el local sigue igual; pagar más (un adelanto, un cobro que
 * la compañía hizo distinto) pide la clave de un administrador. Todo pago queda
 * en la bitácora, y el que pasó el tope dice que fue con clave.
 */
export class RegistrarPagoACompaniaUseCase {
  constructor(
    private readonly servicios: ServicioDeTercerosRepository,
    private readonly operaciones: OperacionDeServicioRepository,
    private readonly movimiento: AplicarMovimientoCuentaUseCase,
    private readonly confirmacion: ConfirmacionDeIdentidadPort,
  ) {}

  async execute(input: {
    servicioId: string;
    monto: number;
    cuentaId: string;
    medioPago?: string;
    id?: string;
    /** La clave de un administrador: solo hace falta para pagar más de lo que se debe. */
    clave?: string;
  }): Promise<{ id: string; servicio: string; monto: number; sobreLoAdeudado: boolean }> {
    const servicio = await this.servicios.buscarPorId(UniqueEntityId.desde(input.servicioId));
    if (servicio === null) {
      throw new ServicioNoEncontradoException(input.servicioId);
    }
    const monto = Math.round(input.monto);
    if (!Number.isFinite(monto) || monto <= 0) {
      throw new OperacionDeServicioInvalidaException('Lo que le pagaste a la compañía tiene que ser mayor que cero.');
    }
    // El reintento del mismo pago ya bajó lo que se debe: no se vuelve a topar.
    if (input.id !== undefined) {
      const yaAnotado = await this.operaciones.buscarRendicion(input.id);
      if (yaAnotado !== null) {
        return { id: input.id, servicio: servicio.nombre, monto: yaAnotado.monto, sobreLoAdeudado: false };
      }
    }
    const saldo = (await this.operaciones.saldosPorServicio()).find((s) => s.servicioId === input.servicioId);
    const debe = (saldo?.aRendir ?? 0) - (saldo?.rendido ?? 0);
    const sobreLoAdeudado = monto > debe;
    if (sobreLoAdeudado) {
      if (input.clave === undefined || input.clave === '') {
        throw new PagoACompaniaPideClaveException(servicio.nombre, debe);
      }
      if (!(await this.confirmacion.confirmar(input.clave))) {
        throw new ClaveIncorrectaException();
      }
    }
    const id = input.id ?? UniqueEntityId.crear().toString();
    const medioPago = input.medioPago ?? 'efectivo';
    await this.movimiento.execute({
      cuentaId: input.cuentaId,
      delta: -monto,
      concepto: `Pago a ${servicio.nombre}`,
      medioPago,
      referenciaId: `rendicion:${id}`,
    });
    await this.operaciones.registrarRendicion({
      id,
      servicioId: input.servicioId,
      monto,
      cuentaId: input.cuentaId,
      medioPago,
      fecha: new Date(),
    });
    return { id, servicio: servicio.nombre, monto, sobreLoAdeudado };
  }
}
