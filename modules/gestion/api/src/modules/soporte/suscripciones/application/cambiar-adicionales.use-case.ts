import { Logger } from '@nestjs/common';
import { diaChileno, inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { CobroDeAdicionales } from '../domain/entities/cobro-de-adicionales.entity';
import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { CobroDeAdicionalesRepository } from '../domain/repositories/cobro-de-adicionales.repository';
import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import {
  MONTO_MINIMO_DEL_CARGO,
  PeriodoDeAdicionales,
  montoProporcional,
  referenciaDelCobroMensual,
  referenciaDelProporcional,
} from '../domain/value-objects/periodo-de-adicionales';
import {
  CobroDeAdicionalesRechazadoException,
  NegocioParaCobrarNoEncontradoException,
  SuscripcionNoVigenteException,
} from '../suscripciones.exceptions';
import { periodoDeAdicionalesEnCurso } from './periodo-de-adicionales-en-curso';
import {
  AdicionalesDelNegocioPort,
  CantidadesDeAdicionales,
  EstadoDeAdicionales,
} from './ports/adicionales-del-negocio.port';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { RegistroDePagosPort } from './ports/registro-de-pagos.port';
import { PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';
import { TarifasPort } from './ports/tarifas.port';

export interface CambiarAdicionalesInput {
  negocioId: string;
  adicionales: CantidadesDeAdicionales;
  ahora?: Date;
}

export interface CambiarAdicionalesOutput {
  adicionales: CantidadesDeAdicionales;
  adicionalesProximos: CantidadesDeAdicionales | null;
  adicionalesBajanEl: string | null;
  montoMensualDeAdicionales: number;
  /** Lo que se le cobró a la tarjeta por este cambio. Cero si no hubo cargo. */
  cobradoAhora: number;
}

/**
 * EL DUEÑO CAMBIA LO QUE SUMA AL PLAN (08-11-2026).
 *
 * Se decide por el monto mensual total. Si sube, se cobra altiro lo proporcional
 * de lo que queda del mes y recién ahí cambia algo. Si baja, no se devuelve nada:
 * lo pagado dura hasta el fin del período y desde ahí se cobra menos.
 */
export class CambiarAdicionalesUseCase {
  private readonly logger = new Logger(CambiarAdicionalesUseCase.name);

  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly cobros: CobroDeAdicionalesRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly adicionales: AdicionalesDelNegocioPort,
    private readonly tarifas: TarifasPort,
    private readonly candado: CandadoDelNegocioPort,
    private readonly pagos: RegistroDePagosPort,
  ) {}

  async execute(input: CambiarAdicionalesInput): Promise<CambiarAdicionalesOutput> {
    const ahora = input.ahora ?? new Date();
    this.adicionales.exigirValidos(input.adicionales);
    return this.candado.conCandado(input.negocioId, async () => {
      const estado = await this.adicionales.consultar(input.negocioId, ahora);
      if (estado === null) {
        throw new NegocioParaCobrarNoEncontradoException();
      }
      const suscripcion = await this.suscripciones.buscarDelNegocioActual();
      if (suscripcion === null || !suscripcion.estado.estaCobrando() || suscripcion.suscripcionExternaId === null) {
        if (!estado.enPrueba) {
          throw new SuscripcionNoVigenteException();
        }
        return this.dejarSinCobrar(input, 0);
      }

      const externa = await this.pasarela.consultarSuscripcion(suscripcion.suscripcionExternaId);
      if (
        suscripcion.periodicidad === 'mensual' &&
        estado.enPrueba &&
        !externa.cobros.some((cobro) => cobro.estado !== 'anulado')
      ) {
        // Pagó mensual en plena prueba (RN-09b): el primer cobro es el fin de la
        // prueba y todavía no hay nada pagado. Los días que quedan son prueba,
        // gratis también para los adicionales: entran en ese primer cobro.
        await this.fijarSiEsMensual(suscripcion, input.adicionales);
        return this.dejarSinCobrar(input, 0);
      }
      const periodo = periodoDeAdicionalesEnCurso(suscripcion.periodicidad, externa, ahora);
      if (periodo === null) {
        // El año todavía no se cobra: el cron parte con el primer cobro del plan.
        if (suscripcion.periodicidad !== 'anual' || suscripcion.estado.tieneProblemas()) {
          throw new SuscripcionNoVigenteException();
        }
        return this.dejarSinCobrar(input, 0);
      }

      const montoActual = this.tarifas.mensualDeAdicionales(estado.vigentes);
      const montoNuevo = this.tarifas.mensualDeAdicionales(input.adicionales);
      if (montoNuevo > montoActual) {
        return this.subir(input, suscripcion, estado, periodo, montoActual, montoNuevo, ahora);
      }
      if (montoNuevo < montoActual) {
        return this.bajar(input, suscripcion, estado, periodo, ahora);
      }
      // Mismo monto: nada que cobrar ni devolver, y se borra la baja que hubiera.
      await this.fijarSiEsMensual(suscripcion, input.adicionales);
      return this.dejarSinCobrar(input, 0);
    });
  }

  private async subir(
    input: CambiarAdicionalesInput,
    suscripcion: Suscripcion,
    estado: EstadoDeAdicionales,
    periodo: PeriodoDeAdicionales,
    montoActual: number,
    montoNuevo: number,
    ahora: Date,
  ): Promise<CambiarAdicionalesOutput> {
    const proporcional = montoProporcional(montoNuevo - montoActual, periodo, diaChileno(ahora));
    const referencia = referenciaDelProporcional(input.negocioId, periodo.desde, estado.vigentes, input.adicionales);
    let cobradoAhora = 0;
    let ordenDePago: string | null = null;

    if (proporcional >= MONTO_MINIMO_DEL_CARGO) {
      if (suscripcion.clienteExternoId === null) {
        throw new SuscripcionNoVigenteException();
      }
      const cargo = await this.pasarela.cobrarAlInstante({
        clienteExternoId: suscripcion.clienteExternoId,
        monto: proporcional,
        asunto: 'Adicionales de HiGestio',
        referencia,
      });
      if (!cargo.pagado) {
        throw new CobroDeAdicionalesRechazadoException();
      }
      cobradoAhora = proporcional;
      ordenDePago = cargo.ordenDePago;
      await this.anotarEnMisPagos(suscripcion, referencia, proporcional, periodo, ahora);
    }

    await this.fijarDespuesDeCobrar(suscripcion, input.adicionales);
    await this.anotarElPeriodoDelAnual(input.negocioId, suscripcion, periodo, montoActual, cobradoAhora, referencia, ordenDePago, ahora);
    return this.dejarSinCobrar(input, cobradoAhora);
  }

  private async bajar(
    input: CambiarAdicionalesInput,
    suscripcion: Suscripcion,
    estado: EstadoDeAdicionales,
    periodo: PeriodoDeAdicionales,
    ahora: Date,
  ): Promise<CambiarAdicionalesOutput> {
    await this.fijarSiEsMensual(suscripcion, input.adicionales);
    const bajanEl = inicioDelDiaChileno(periodo.hasta);
    await this.adicionales.programarBaja(input.negocioId, input.adicionales, bajanEl, ahora);
    return {
      adicionales: estado.vigentes,
      adicionalesProximos: input.adicionales,
      adicionalesBajanEl: bajanEl.toISOString(),
      montoMensualDeAdicionales: this.tarifas.mensualDeAdicionales(estado.vigentes),
      cobradoAhora: 0,
    };
  }

  /** Ya se cobró: si falla acá se anota en el log y el dueño recibe lo que pagó. */
  private async anotarEnMisPagos(
    suscripcion: Suscripcion,
    referencia: string,
    monto: number,
    periodo: PeriodoDeAdicionales,
    ahora: Date,
  ): Promise<void> {
    try {
      await this.pagos.registrarCargoDeAdicionales({
        negocioId: suscripcion.negocioId,
        proveedor: suscripcion.proveedor,
        referencia,
        plan: suscripcion.plan,
        monto,
        periodoDesde: ahora,
        periodoHasta: inicioDelDiaChileno(periodo.hasta),
        nota: 'Adicionales, lo que quedaba del mes',
        pagadoEl: ahora,
      });
    } catch (error) {
      this.logger.error(
        `Se cobraron adicionales del negocio ${suscripcion.negocioId} y no quedaron en sus pagos`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  private async dejarSinCobrar(input: CambiarAdicionalesInput, cobradoAhora: number): Promise<CambiarAdicionalesOutput> {
    await this.adicionales.dejar(input.negocioId, input.adicionales);
    return {
      adicionales: input.adicionales,
      adicionalesProximos: null,
      adicionalesBajanEl: null,
      montoMensualDeAdicionales: this.tarifas.mensualDeAdicionales(input.adicionales),
      cobradoAhora,
    };
  }

  private async fijarSiEsMensual(suscripcion: Suscripcion, cantidades: CantidadesDeAdicionales): Promise<void> {
    if (suscripcion.periodicidad === 'mensual' && suscripcion.suscripcionExternaId !== null) {
      await this.pasarela.fijarAdicionales(suscripcion.suscripcionExternaId, this.tarifas.lineasDeAdicionales(cantidades));
    }
  }

  /**
   * Ya se cobró: si la pasarela falla acá, el dueño igual recibe lo que pagó.
   * Repetir el mismo pedido no vuelve a cobrar y deja las cantidades bien.
   */
  private async fijarDespuesDeCobrar(suscripcion: Suscripcion, cantidades: CantidadesDeAdicionales): Promise<void> {
    try {
      await this.fijarSiEsMensual(suscripcion, cantidades);
    } catch (error) {
      this.logger.error(
        `Se cobraron los adicionales del negocio ${suscripcion.negocioId} y la pasarela no aceptó las cantidades`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /**
   * LO QUE EL CRON DEBE COBRAR DE ESTE MES, en el anual. Si no había nada, el mes
   * quedó cubierto con este proporcional. Si ya tenía adicionales y el cron no
   * alcanzó a pasar, le falta cobrar solo lo que había antes de esta compra.
   */
  private async anotarElPeriodoDelAnual(
    negocioId: string,
    suscripcion: Suscripcion,
    periodo: PeriodoDeAdicionales,
    montoActual: number,
    cobradoAhora: number,
    referencia: string,
    ordenDePago: string | null,
    ahora: Date,
  ): Promise<void> {
    if (suscripcion.periodicidad !== 'anual' || (await this.cobros.buscarDelPeriodo(periodo.desde)) !== null) {
      return;
    }
    await this.cobros.guardar(
      montoActual > 0
        ? CobroDeAdicionales.pendiente(
            {
              negocioId,
              periodoDesde: periodo.desde,
              monto: montoActual,
              referencia: referenciaDelCobroMensual(negocioId, periodo.desde),
            },
            ahora,
          )
        : CobroDeAdicionales.cubierto(
            { negocioId, periodoDesde: periodo.desde, monto: cobradoAhora, referencia, ordenDePago },
            ahora,
          ),
    );
  }
}
