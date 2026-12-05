import { Logger } from '@nestjs/common';
import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import { CompletarInscripcion } from './completar-inscripcion';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';

/** Lo que se le deja a la vuelta del navegador antes de ir a preguntar por ella. */
export const MINUTOS_DE_ESPERA_A_LA_VUELTA = 5;

/** Después de esto, una inscripción que no se completó se da por abandonada. */
export const DIAS_QUE_SE_REVISA_UNA_INSCRIPCION = 2;

export interface CompletarInscripcionesEnCursoOutput {
  revisadas: number;
  completadas: number;
  conError: number;
}

/**
 * LAS INSCRIPCIONES DE TARJETA QUE QUEDARON A MEDIAS.
 *
 * El dueño inscribe la tarjeta en la pasarela y vuelve a HiGestio por el
 * navegador, y es esa vuelta la que crea la suscripción. Si la vuelta no llega
 * (cerró la pestaña, se le cortó la red), la tarjeta queda inscrita en la
 * pasarela y acá la suscripción queda pendiente para siempre: sin cobro, y con
 * el dueño creyendo que pagó. Pasó en el sandbox el 19-09-2026.
 *
 * Esto hace lo que habría hecho la vuelta, con el token que se guardó al
 * mandarlo a inscribir: le pregunta a la pasarela cómo terminó y, si la tarjeta
 * quedó inscrita, completa igual que la vuelta (`CompletarInscripcion`). Sirve
 * también para el cambio de tarjeta, que la pasarela aplica apenas se inscribe
 * la nueva.
 *
 * Deja pasar unos minutos para no pisarle el trabajo a la vuelta normal, y deja
 * de preguntar a los dos días: una inscripción abandonada no se va a completar.
 * Una que la pasarela todavía no da por inscrita (el dueño sigue escribiendo la
 * tarjeta) se deja para la próxima pasada.
 */
export class CompletarInscripcionesEnCursoUseCase {
  private readonly logger = new Logger(CompletarInscripcionesEnCursoUseCase.name);

  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly candado: CandadoDelNegocioPort,
    private readonly completarInscripcion: CompletarInscripcion,
  ) {}

  async execute(input: { ahora?: Date } = {}): Promise<CompletarInscripcionesEnCursoOutput> {
    const salida: CompletarInscripcionesEnCursoOutput = { revisadas: 0, completadas: 0, conError: 0 };
    const nombre = this.pasarela.nombre;
    if (nombre === 'apagada') {
      return salida;
    }
    const ahora = input.ahora ?? new Date();
    const pedidasDesde = new Date(ahora.getTime() - DIAS_QUE_SE_REVISA_UNA_INSCRIPCION * 86_400_000);
    const pedidasHasta = new Date(ahora.getTime() - MINUTOS_DE_ESPERA_A_LA_VUELTA * 60_000);

    const candidatas = await this.suscripciones.listarConInscripcionEnCursoEntreTodosLosNegocios(
      nombre,
      pedidasDesde,
      pedidasHasta,
    );
    for (const candidata of candidatas) {
      const token = candidata.inscripcionEnCurso?.token;
      if (token === undefined) {
        continue;
      }
      try {
        await this.candado.conCandado(candidata.negocioId, async () => {
          // Se relee bajo el candado: la vuelta pudo haber llegado recién, o el
          // dueño pudo haber empezado otra inscripción.
          const vigente = await this.suscripciones.buscarDelNegocioActual();
          if (vigente === null || !vigente.id.equals(candidata.id) || vigente.inscripcionEnCurso?.token !== token) {
            return;
          }
          salida.revisadas += 1;
          if ((await this.completarInscripcion.completar(vigente, token, ahora)) === 'ok') {
            salida.completadas += 1;
          }
        });
      } catch (error) {
        salida.conError += 1;
        this.logger.warn(
          `No pudimos revisar la inscripción de tarjeta de la suscripción ${candidata.id.toString()} del negocio ${candidata.negocioId}`,
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    return salida;
  }
}
