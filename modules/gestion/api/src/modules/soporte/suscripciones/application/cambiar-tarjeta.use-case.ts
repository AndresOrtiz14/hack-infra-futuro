import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import {
  NegocioParaCobrarNoEncontradoException,
  PasarelaApagadaException,
  SuscripcionNoVigenteException,
} from '../suscripciones.exceptions';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { DatosDelNegocioPort } from './ports/datos-del-negocio.port';
import { PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';

export interface CambiarTarjetaInput {
  negocioId: string;
  /** Desde qué origen del front se pidió, ya validado. A ese se vuelve después de inscribir. */
  origenDeVuelta?: string | null;
  ahora?: Date;
}

/**
 * CAMBIAR LA TARJETA (O3-RF9): la misma inscripción de O3-RF4, sobre el
 * cliente que ya existe en la pasarela.
 *
 * La vuelta pasa por el mismo camino que la primera vez, y es la suscripción la
 * que dice qué hacer: como ya está creada en la pasarela, la vuelta solo anota
 * la tarjeta nueva y NO crea otra suscripción.
 */
export class CambiarTarjetaUseCase {
  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly negocios: DatosDelNegocioPort,
    private readonly candado: CandadoDelNegocioPort,
  ) {}

  async execute(input: CambiarTarjetaInput): Promise<{ url: string }> {
    if (this.pasarela.nombre === 'apagada') {
      throw new PasarelaApagadaException();
    }

    return this.candado.conCandado(input.negocioId, async () => {
      const suscripcion = await this.suscripciones.buscarDelNegocioActual();
      if (suscripcion === null) {
        throw new SuscripcionNoVigenteException();
      }
      suscripcion.exigirQueEsteCobrando();
      // Una suscripción de otra pasarela (la simulada de desarrollo contra Flow)
      // no tiene cliente en esta: no hay tarjeta que cambiar.
      if (suscripcion.proveedor !== this.pasarela.nombre || suscripcion.clienteExternoId === null) {
        throw new SuscripcionNoVigenteException();
      }

      const negocio = await this.negocios.buscar(input.negocioId);
      if (negocio === null) {
        throw new NegocioParaCobrarNoEncontradoException();
      }

      const ahora = input.ahora ?? new Date();
      suscripcion.recordarOrigenDeVuelta(input.origenDeVuelta ?? null, ahora);
      await this.suscripciones.guardar(suscripcion);

      const { url, token } = await this.pasarela.prepararInscripcion({
        suscripcionId: suscripcion.id.toString(),
        clienteExternoId: suscripcion.clienteExternoId,
        subdominio: negocio.subdominio,
        origenDeVuelta: suscripcion.origenDeVuelta,
      });
      // La pasarela reemplaza la tarjeta apenas se inscribe la nueva: si la
      // vuelta no llega, la revisión anota acá la que quedó cobrando.
      suscripcion.anotarInscripcionEnCurso(token, ahora);
      await this.suscripciones.guardar(suscripcion);
      return { url };
    });
  }
}
