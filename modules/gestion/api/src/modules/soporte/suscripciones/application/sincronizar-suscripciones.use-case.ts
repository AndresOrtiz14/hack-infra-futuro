import { Logger } from '@nestjs/common';
import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import { AplicarLoQueDiceLaPasarela } from './aplicar-lo-que-dice-la-pasarela';
import { DIAS_QUE_UNA_CANCELADA_PUEDE_COBRAR } from './confirmar-pago-notificado.use-case';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';

export interface SincronizarSuscripcionesOutput {
  revisadas: number;
  pagosRegistrados: number;
  conError: number;
}

/**
 * LA SINCRONIZACIÓN DIARIA (O3-RF7), por si un aviso de pago no llegó.
 *
 * Pregunta en la pasarela por cada suscripción que puede estar cobrando y
 * aplica lo que conteste. Es el mismo camino del aviso, así que un pago que ya
 * se registró por el aviso contesta "ya estaba" y no corre el mes dos veces.
 *
 * Una suscripción que falla no deja sin revisar a las demás.
 */
export class SincronizarSuscripcionesUseCase {
  private readonly logger = new Logger(SincronizarSuscripcionesUseCase.name);

  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly candado: CandadoDelNegocioPort,
    private readonly aplicador: AplicarLoQueDiceLaPasarela,
  ) {}

  async execute(input: { ahora?: Date } = {}): Promise<SincronizarSuscripcionesOutput> {
    const salida: SincronizarSuscripcionesOutput = { revisadas: 0, pagosRegistrados: 0, conError: 0 };
    const nombre = this.pasarela.nombre;
    if (nombre === 'apagada') {
      return salida;
    }
    const ahora = input.ahora ?? new Date();
    const canceladasDesde = new Date(ahora.getTime() - DIAS_QUE_UNA_CANCELADA_PUEDE_COBRAR * 86_400_000);

    const candidatas = await this.suscripciones.listarCobrablesEntreTodosLosNegocios(nombre, canceladasDesde);
    for (const candidata of candidatas) {
      try {
        await this.candado.conCandado(candidata.negocioId, async () => {
          const vigente = await this.suscripciones.buscarDelNegocioActual();
          if (vigente === null || vigente.suscripcionExternaId === null || !vigente.id.equals(candidata.id)) {
            return;
          }
          const externa = await this.pasarela.consultarSuscripcion(vigente.suscripcionExternaId);
          const resumen = await this.aplicador.aplicar(vigente, externa, ahora);
          salida.revisadas += 1;
          salida.pagosRegistrados += resumen.registrados;
        });
      } catch (error) {
        salida.conError += 1;
        this.logger.warn(
          `No pudimos sincronizar la suscripción ${candidata.id.toString()} del negocio ${candidata.negocioId}`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return salida;
  }
}
