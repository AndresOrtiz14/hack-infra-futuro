import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import { PasarelaApagadaException, SuscripcionNoVigenteException } from '../suscripciones.exceptions';
import { AplicarLoQueDiceLaPasarela } from './aplicar-lo-que-dice-la-pasarela';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';
import { VistaDeSuscripcion, vistaDeSuscripcion } from './vista-de-suscripcion';

export interface CancelarSuscripcionInput {
  negocioId: string;
  ahora?: Date;
}

/**
 * CANCELAR (O3-RF8): la pasarela deja de cobrar desde el período siguiente.
 *
 * No se devuelve plata ni se corta el plan: lo pagado sigue valiendo hasta el
 * `pagadoHasta`, y después aplica lo mismo que a una prueba vencida (O2).
 *
 * Primero la pasarela y después acá. Al revés, un error de red dejaría la
 * suscripción cancelada en pantalla y a la pasarela cobrando el mes siguiente.
 */
export class CancelarSuscripcionUseCase {
  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly candado: CandadoDelNegocioPort,
    private readonly aplicador: AplicarLoQueDiceLaPasarela,
  ) {}

  async execute(input: CancelarSuscripcionInput): Promise<VistaDeSuscripcion> {
    if (this.pasarela.nombre === 'apagada') {
      throw new PasarelaApagadaException();
    }
    const ahora = input.ahora ?? new Date();

    return this.candado.conCandado(input.negocioId, async () => {
      const suscripcion = await this.suscripciones.buscarDelNegocioActual();
      if (suscripcion === null) {
        throw new SuscripcionNoVigenteException();
      }
      suscripcion.exigirQueEsteCobrando();
      if (suscripcion.proveedor !== this.pasarela.nombre || suscripcion.suscripcionExternaId === null) {
        throw new SuscripcionNoVigenteException();
      }

      const externa = await this.pasarela.cancelarAlFinDelPeriodo(suscripcion.suscripcionExternaId);
      await this.aplicador.aplicar(suscripcion, externa, ahora);

      // La pasarela aceptó la cancelación. Si su respuesta todavía no la
      // refleja, se anota igual: el comerciante pidió cancelar y la pasarela
      // dijo que sí. La sincronización diaria corrige si la pasarela sigue
      // cobrando.
      if (!suscripcion.estado.esCancelada()) {
        suscripcion.cancelar(ahora);
        await this.suscripciones.guardar(suscripcion);
      }
      return vistaDeSuscripcion(suscripcion);
    });
  }
}
