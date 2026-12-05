import { Logger } from '@nestjs/common';
import { EventPublisher } from '@shared/application/event-publisher';
import { inicioDelDiaChileno } from '@shared/domain/dia-chileno';
import { CobroDeAdicionales } from '../domain/entities/cobro-de-adicionales.entity';
import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { CobroDeAdicionalesRepository } from '../domain/repositories/cobro-de-adicionales.repository';
import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import {
  PeriodoDeAdicionales,
  diaMasMeses,
  referenciaDelCobroMensual,
} from '../domain/value-objects/periodo-de-adicionales';
import { periodoDeAdicionalesEnCurso } from './periodo-de-adicionales-en-curso';
import { AdicionalesDelNegocioPort, SIN_ADICIONALES } from './ports/adicionales-del-negocio.port';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';
import { RegistroDePagosPort } from './ports/registro-de-pagos.port';
import { TarifasPort } from './ports/tarifas.port';

export interface CobrarAdicionalesDeAnualesOutput {
  intentados: number;
  cobrados: number;
  rechazados: number;
  conError: number;
}

/** Más que un año: una anual cancelada sigue cobrando adicionales mientras lo pagado dure. */
const DIAS_QUE_UNA_ANUAL_CANCELADA_PUEDE_COBRAR = 420;
const MS_POR_DIA = 24 * 60 * 60 * 1000;

/**
 * EL COBRO MENSUAL DE LOS ADICIONALES DE QUIEN PAGA EL PLAN POR AÑO.
 *
 * La suscripción de Flow es del año y no se toca, así que cada mes se cobra con
 * un cargo aparte. Una vez por período y negocio: la fila y su referencia estable
 * hacen que correr dos veces no cobre dos veces.
 *
 * Una tarjeta rechazada se reintenta una vez al día, tres intentos en total. Si
 * no pasa, los adicionales bajan a cero: no se saca a nadie, solo no puede crear
 * más. Una pasarela caída no cuenta como intento.
 *
 * Un negocio que falla no deja sin revisar a los demás.
 */
export class CobrarAdicionalesDeAnualesUseCase {
  private readonly logger = new Logger(CobrarAdicionalesDeAnualesUseCase.name);

  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly cobros: CobroDeAdicionalesRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly adicionales: AdicionalesDelNegocioPort,
    private readonly tarifas: TarifasPort,
    private readonly candado: CandadoDelNegocioPort,
    private readonly publisher: EventPublisher,
    private readonly pagos: RegistroDePagosPort,
  ) {}

  async execute(input: { ahora?: Date } = {}): Promise<CobrarAdicionalesDeAnualesOutput> {
    const salida: CobrarAdicionalesDeAnualesOutput = { intentados: 0, cobrados: 0, rechazados: 0, conError: 0 };
    const nombre = this.pasarela.nombre;
    if (nombre === 'apagada') {
      return salida;
    }
    const ahora = input.ahora ?? new Date();
    const canceladasDesde = new Date(ahora.getTime() - DIAS_QUE_UNA_ANUAL_CANCELADA_PUEDE_COBRAR * MS_POR_DIA);
    const candidatas = (await this.suscripciones.listarCobrablesEntreTodosLosNegocios(nombre, canceladasDesde)).filter(
      (suscripcion) => this.seRevisa(suscripcion),
    );

    for (const candidata of candidatas) {
      try {
        await this.candado.conCandado(candidata.negocioId, () => this.cobrarUna(candidata, salida, ahora));
      } catch (error) {
        salida.conError += 1;
        this.logger.warn(
          `No pudimos cobrar los adicionales del negocio ${candidata.negocioId}`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return salida;
  }

  /** Una anual cancelada sigue: lo pagado del año todavía corre. Una mensual cancelada ya no cobra. */
  private seRevisa(suscripcion: Suscripcion): boolean {
    return suscripcion.estado.estaCobrando() || (suscripcion.periodicidad === 'anual' && suscripcion.estado.esCancelada());
  }

  private async cobrarUna(
    candidata: Suscripcion,
    salida: CobrarAdicionalesDeAnualesOutput,
    ahora: Date,
  ): Promise<void> {
    const vigente = await this.suscripciones.buscarDelNegocioActual();
    if (
      vigente === null ||
      !vigente.id.equals(candidata.id) ||
      !this.seRevisa(vigente) ||
      vigente.suscripcionExternaId === null ||
      vigente.clienteExternoId === null
    ) {
      return;
    }
    if (vigente.periodicidad === 'mensual') {
      // Solo el primer mes que quedó sin resolver: lo demás va en la suscripción.
      const pendiente = await this.cobros.buscarPendiente();
      if (pendiente !== null && pendiente.puedeIntentarseEl(ahora)) {
        await this.intentar(vigente, pendiente, diaMasMeses(pendiente.periodoDesde, 1), salida, ahora);
      }
      return;
    }

    const estado = await this.adicionales.consultar(vigente.negocioId, ahora);
    const monto = estado === null ? 0 : this.tarifas.mensualDeAdicionales(estado.vigentes);
    if (estado === null || monto === 0) {
      return;
    }
    const externa = await this.pasarela.consultarSuscripcion(vigente.suscripcionExternaId);
    const periodo = periodoDeAdicionalesEnCurso('anual', externa, ahora);
    if (periodo === null) {
      // Cancelada y se acabó lo pagado: ya no hay qué cobrar y los adicionales bajan.
      if (vigente.estado.esCancelada() && !estado.enPrueba) {
        await this.adicionales.dejar(vigente.negocioId, SIN_ADICIONALES);
      }
      return;
    }

    const cobro = await this.cobroDelPeriodo(vigente.negocioId, periodo, monto, ahora);
    if (cobro.puedeIntentarseEl(ahora)) {
      await this.intentar(vigente, cobro, periodo.hasta, salida, ahora);
    }
  }

  private async intentar(
    vigente: Suscripcion,
    cobro: CobroDeAdicionales,
    hasta: string,
    salida: CobrarAdicionalesDeAnualesOutput,
    ahora: Date,
  ): Promise<void> {
    salida.intentados += 1;
    const cargo = await this.pasarela.cobrarAlInstante({
      clienteExternoId: vigente.clienteExternoId ?? '',
      monto: cobro.monto,
      asunto: 'Adicionales de HiGestio, cobro mensual',
      referencia: cobro.referencia,
    });
    if (cargo.pagado) {
      // Antes de dar el cobro por hecho: si esto falla, mañana se reintenta con
      // la misma referencia, la pasarela contesta "ya pagada" y se anota.
      await this.pagos.registrarCargoDeAdicionales({
        negocioId: vigente.negocioId,
        proveedor: vigente.proveedor,
        referencia: cobro.referencia,
        plan: vigente.plan,
        monto: cobro.monto,
        periodoDesde: inicioDelDiaChileno(cobro.periodoDesde),
        periodoHasta: inicioDelDiaChileno(hasta),
        nota: 'Adicionales, cobro mensual',
        pagadoEl: ahora,
      });
      cobro.marcarPagado(cargo.ordenDePago, ahora);
      await this.cobros.guardar(cobro);
      salida.cobrados += 1;
      return;
    }

    const seAcabaron = cobro.registrarRechazo(ahora);
    if (seAcabaron && vigente.periodicidad === 'mensual' && vigente.suscripcionExternaId !== null) {
      // La suscripción tampoco los puede seguir cobrando.
      await this.pasarela.fijarAdicionales(vigente.suscripcionExternaId, this.tarifas.lineasDeAdicionales(SIN_ADICIONALES));
    }
    await this.cobros.guardar(cobro);
    if (seAcabaron) {
      salida.rechazados += 1;
      await this.adicionales.dejar(vigente.negocioId, SIN_ADICIONALES);
      vigente.avisarCobroDeAdicionalesRechazado(cobro.referencia, cobro.monto, ahora);
      await this.publisher.publish(vigente.pullDomainEvents());
    }
  }

  /** La fila se escribe antes de cobrar: la referencia queda fija desde el primer intento. */
  private async cobroDelPeriodo(
    negocioId: string,
    periodo: PeriodoDeAdicionales,
    monto: number,
    ahora: Date,
  ): Promise<CobroDeAdicionales> {
    const existente = await this.cobros.buscarDelPeriodo(periodo.desde);
    if (existente !== null) {
      return existente;
    }
    const nuevo = CobroDeAdicionales.pendiente(
      { negocioId, periodoDesde: periodo.desde, monto, referencia: referenciaDelCobroMensual(negocioId, periodo.desde) },
      ahora,
    );
    await this.cobros.guardar(nuevo);
    return nuevo;
  }
}
