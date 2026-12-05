import { Suscripcion } from '../domain/entities/suscripcion.entity';
import { periodicidad, planContratado } from '../domain/value-objects/plan-contratado';
import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import {
  FaltaCorreoParaCobrarException,
  NegocioParaCobrarNoEncontradoException,
  PasarelaApagadaException,
} from '../suscripciones.exceptions';
import { CandadoDelNegocioPort } from './ports/candado-del-negocio.port';
import { DatosDelNegocioPort } from './ports/datos-del-negocio.port';
import { PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';

export interface IniciarPagoConTarjetaInput {
  negocioId: string;
  plan: string;
  /** `mensual` (por omisión, como antes del 11-10-2026) o `anual`. */
  periodicidad?: string;
  /** Desde qué origen del front se pidió, ya validado. A ese se vuelve después de pagar. */
  origenDeVuelta?: string | null;
  ahora?: Date;
}

/**
 * PAGAR CON TARJETA (O3-RF4).
 *
 * Deja la suscripción pendiente, crea al negocio como cliente en la pasarela
 * la primera vez, y devuelve la dirección donde el dueño inscribe su tarjeta.
 * El cobro todavía no existe: nace a la vuelta, cuando la pasarela confirma
 * que la tarjeta quedó inscrita.
 *
 * El monto NO entra por acá: el front solo elige el plan y si paga por mes o
 * por año (O3-RN3).
 */
export class IniciarPagoConTarjetaUseCase {
  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pasarela: PasarelaDeCobroPort,
    private readonly negocios: DatosDelNegocioPort,
    private readonly candado: CandadoDelNegocioPort,
  ) {}

  async execute(input: IniciarPagoConTarjetaInput): Promise<{ url: string }> {
    const nombre = this.pasarela.nombre;
    if (nombre === 'apagada') {
      throw new PasarelaApagadaException();
    }
    const plan = planContratado(input.plan);
    const cadaCuanto = periodicidad(input.periodicidad ?? 'mensual');
    const ahora = input.ahora ?? new Date();

    return this.candado.conCandado(input.negocioId, async () => {
      const negocio = await this.negocios.buscar(input.negocioId);
      if (negocio === null) {
        throw new NegocioParaCobrarNoEncontradoException();
      }
      if (negocio.correo === null) {
        throw new FaltaCorreoParaCobrarException();
      }

      let suscripcion = await this.suscripciones.buscarDelNegocioActual();
      if (suscripcion === null) {
        suscripcion = Suscripcion.iniciar(
          { negocioId: input.negocioId, proveedor: nombre, plan, periodicidad: cadaCuanto },
          ahora,
        );
      } else {
        suscripcion.contratarDeNuevo({ proveedor: nombre, plan, periodicidad: cadaCuanto }, ahora);
      }

      suscripcion.recordarOrigenDeVuelta(input.origenDeVuelta ?? null, ahora);

      let clienteExternoId = suscripcion.clienteExternoId;
      if (clienteExternoId === null) {
        clienteExternoId = await this.pasarela.registrarCliente({
          negocioId: input.negocioId,
          nombre: negocio.nombre,
          correo: negocio.correo,
        });
        suscripcion.asignarClienteExterno(clienteExternoId, ahora);
      }

      // Se guarda ANTES de mandar al navegador a la pasarela: la vuelta busca
      // la suscripción por su id, y tiene que encontrarla. Y el cliente recién
      // creado no se pierde si lo que sigue falla.
      await this.suscripciones.guardar(suscripcion);

      const { url, token } = await this.pasarela.prepararInscripcion({
        suscripcionId: suscripcion.id.toString(),
        clienteExternoId,
        subdominio: negocio.subdominio,
        origenDeVuelta: suscripcion.origenDeVuelta,
      });
      // Por si la vuelta nunca llega: con esto la revisión la completa igual.
      suscripcion.anotarInscripcionEnCurso(token, ahora);
      await this.suscripciones.guardar(suscripcion);
      return { url };
    });
  }
}
