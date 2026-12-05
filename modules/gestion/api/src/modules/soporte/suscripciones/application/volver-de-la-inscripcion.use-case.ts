import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import { SuscripcionNoEncontradaException } from '../suscripciones.exceptions';
import { CompletarInscripcion } from './completar-inscripcion';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { DatosDelNegocioPort } from './ports/datos-del-negocio.port';

export interface VolverDeLaInscripcionInput {
  suscripcionId: string;
  /** Lo único que manda la pasarela. No prueba nada: con él se le pregunta. */
  token: string;
  ahora?: Date;
}

export interface VolverDeLaInscripcionOutput {
  resultado: 'ok' | 'error';
  /** A qué negocio se devuelve al navegador. */
  subdominio: string;
  /** Desde qué origen del front se pidió pagar; la infraestructura lo vuelve a validar. */
  origenDeVuelta: string | null;
}

/**
 * LA VUELTA DE LA INSCRIPCIÓN DE LA TARJETA (O3-RF5).
 *
 * La pasarela devuelve al navegador con un token, y con ese token se completa
 * la inscripción (`CompletarInscripcion`): si la tarjeta quedó inscrita se crea
 * la suscripción en la pasarela y se aplica lo que conteste.
 *
 * El resultado es para el navegador, que vuelve a la pestaña Plan: `ok` si la
 * suscripción quedó cobrando bien, `error` si la tarjeta no quedó inscrita o si
 * el primer cobro fue rechazado. Nunca lanza por un problema de la pasarela: el
 * comerciante tiene que volver a su pantalla igual, no a una página de error.
 *
 * REPETIR LA VUELTA NO CREA OTRA SUSCRIPCIÓN. Bajo el candado del negocio la
 * segunda encuentra la suscripción ya creada y solo anota la tarjeta; es el
 * mismo camino que usa cambiar la tarjeta. Lo mismo si la revisión de
 * inscripciones la completó antes.
 */
export class VolverDeLaInscripcionUseCase {
  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly negocios: DatosDelNegocioPort,
    private readonly candado: CandadoDelNegocioPort,
    private readonly completarInscripcion: CompletarInscripcion,
  ) {}

  async execute(input: VolverDeLaInscripcionInput): Promise<VolverDeLaInscripcionOutput> {
    const ahora = input.ahora ?? new Date();
    const encontrada = await this.suscripciones.buscarPorIdEntreTodosLosNegocios(input.suscripcionId);
    if (encontrada === null) {
      throw new SuscripcionNoEncontradaException();
    }
    const negocio = await this.negocios.buscar(encontrada.negocioId);
    if (negocio === null) {
      throw new SuscripcionNoEncontradaException();
    }

    const resultado = await this.candado.conCandado(encontrada.negocioId, async () => {
      // Se relee bajo el candado: otra vuelta, o la revisión, pudo haberla
      // completado mientras esta esperaba.
      const suscripcion = await this.suscripciones.buscarDelNegocioActual();
      if (suscripcion === null || suscripcion.id.toString() !== input.suscripcionId) {
        return 'error' as const;
      }
      return this.completarInscripcion.completar(suscripcion, input.token, ahora);
    });
    return { resultado, subdominio: negocio.subdominio, origenDeVuelta: encontrada.origenDeVuelta };
  }
}
