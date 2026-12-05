import { Logger } from '@nestjs/common';
import { diaChileno, inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { CobroDeAdicionales } from '../domain/entities/cobro-de-adicionales.entity';
import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { CobroDeAdicionalesRepository } from '../domain/repositories/cobro-de-adicionales.repository';
import {
  PeriodoDeAdicionales,
  diaMasMeses,
  referenciaDelCobroMensual,
} from '../domain/value-objects/periodo-de-adicionales';
import { periodoDeAdicionalesEnCurso } from './periodo-de-adicionales-en-curso';
import { AdicionalesDelNegocioPort, SIN_ADICIONALES } from './ports/adicionales-del-negocio.port';
import { PasarelaDeCobroPort, SuscripcionExterna } from './ports/pasarela-de-cobro.port';
import { RegistroDePagosPort } from './ports/registro-de-pagos.port';
import { TarifasPort } from './ports/tarifas.port';

/**
 * LO QUE SUMÓ MIENTRAS PROBABA, AL ACTIVAR EL PLAN MENSUAL.
 *
 * Flow cobra el primer mes del plan al suscribir, y un ítem agregado después
 * solo afecta lo que sigue. Por eso el primer mes de los adicionales se cobra
 * aparte, entero y con referencia estable. Si el plan parte corrido, el ítem
 * entra en el primer cobro de Flow y no hay cargo aparte. En anual no se hace
 * nada acá: lo toma el cron, y parte con el primer cobro del plan.
 *
 * Si la tarjeta rechaza el cargo, el plan no se pierde: los adicionales bajan a
 * cero y se avisa. Si la pasarela no responde no se sabe qué pasó: la fila queda
 * pendiente y el cron reintenta con la misma referencia.
 *
 * Nunca lanza: la suscripción del plan ya quedó creada.
 */
export class PonerAdicionalesAlContratar {
  private readonly logger = new Logger(PonerAdicionalesAlContratar.name);

  constructor(
    private readonly cobros: CobroDeAdicionalesRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly adicionales: AdicionalesDelNegocioPort,
    private readonly tarifas: TarifasPort,
    private readonly pagos: RegistroDePagosPort,
  ) {}

  /** `inicio` es el día del primer cobro si el plan parte corrido; `null` si se cobró al suscribir. */
  async poner(suscripcion: Suscripcion, externa: SuscripcionExterna, inicio: Date | null, ahora: Date): Promise<void> {
    if (suscripcion.periodicidad !== 'mensual') {
      return;
    }
    try {
      const estado = await this.adicionales.consultar(suscripcion.negocioId, ahora);
      const cantidades = estado === null ? null : (estado.proximos ?? estado.vigentes);
      if (cantidades === null || this.tarifas.mensualDeAdicionales(cantidades) === 0) {
        return;
      }
      // Si el primer cobro del plan rebotó, el plan no quedó activo: no se le cobra otra cosa.
      const reboto = externa.morosa || externa.cobros.some((cobro) => cobro.rechazado);
      if (inicio === null && !reboto) {
        const monto = this.tarifas.mensualDeAdicionales(cantidades);
        if (!(await this.cobrarElPrimerMes(suscripcion, externa, monto, ahora))) {
          return;
        }
      }
      await this.pasarela.fijarAdicionales(externa.id, this.tarifas.lineasDeAdicionales(cantidades));
    } catch (error) {
      this.logger.error(
        `Los adicionales del negocio ${suscripcion.negocioId} no quedaron en su suscripción`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }

  /** Devuelve `false` si la tarjeta lo rechazó y los adicionales quedaron en cero. */
  private async cobrarElPrimerMes(
    suscripcion: Suscripcion,
    externa: SuscripcionExterna,
    monto: number,
    ahora: Date,
  ): Promise<boolean> {
    const hoy = diaChileno(ahora);
    const periodo: PeriodoDeAdicionales = periodoDeAdicionalesEnCurso('mensual', externa, ahora) ?? {
      desde: hoy,
      hasta: diaMasMeses(hoy, 1),
    };
    const existente = await this.cobros.buscarDelPeriodo(periodo.desde);
    if (existente?.estado === 'pagada') {
      return true;
    }
    const cobro =
      existente ??
      CobroDeAdicionales.pendiente(
        {
          negocioId: suscripcion.negocioId,
          periodoDesde: periodo.desde,
          monto,
          referencia: referenciaDelCobroMensual(suscripcion.negocioId, periodo.desde),
        },
        ahora,
      );
    cobro.reabrir(monto, ahora);
    await this.cobros.guardar(cobro);

    let cargo;
    try {
      cargo = await this.pasarela.cobrarAlInstante({
        clienteExternoId: suscripcion.clienteExternoId ?? '',
        monto,
        asunto: 'Adicionales de HiGestio, primer mes',
        referencia: cobro.referencia,
      });
    } catch (error) {
      this.logger.warn(
        `No se supo si se cobró el primer mes de adicionales del negocio ${suscripcion.negocioId}: lo reintenta el cron`,
        error instanceof Error ? error.message : String(error),
      );
      return true;
    }

    if (!cargo.pagado) {
      cobro.rechazarDeUnaVez(ahora);
      await this.cobros.guardar(cobro);
      await this.adicionales.dejar(suscripcion.negocioId, SIN_ADICIONALES);
      suscripcion.avisarCobroDeAdicionalesRechazado(cobro.referencia, monto, ahora);
      return false;
    }

    cobro.marcarPagado(cargo.ordenDePago, ahora);
    await this.cobros.guardar(cobro);
    await this.anotarEnMisPagos(suscripcion, cobro, periodo, ahora);
    return true;
  }

  private async anotarEnMisPagos(
    suscripcion: Suscripcion,
    cobro: CobroDeAdicionales,
    periodo: PeriodoDeAdicionales,
    ahora: Date,
  ): Promise<void> {
    try {
      await this.pagos.registrarCargoDeAdicionales({
        negocioId: suscripcion.negocioId,
        proveedor: suscripcion.proveedor,
        referencia: cobro.referencia,
        plan: suscripcion.plan,
        monto: cobro.monto,
        periodoDesde: inicioDelDiaChileno(periodo.desde),
        periodoHasta: inicioDelDiaChileno(periodo.hasta),
        nota: 'Adicionales, primer mes',
        pagadoEl: ahora,
      });
    } catch (error) {
      this.logger.error(
        `Se cobró el primer mes de adicionales del negocio ${suscripcion.negocioId} y no quedó en sus pagos`,
        error instanceof Error ? error.stack : String(error),
      );
    }
  }
}
