import { SuscripcionRepository } from '../domain/repositories/suscripcion.repository';
import { NombreDePasarela, PasarelaDeCobroPort } from './ports/pasarela-de-cobro.port';
import { VistaDeSuscripcion, vistaDeSuscripcion } from './vista-de-suscripcion';

export interface CobroConTarjetaDelNegocio {
  pasarela: NombreDePasarela;
  suscripcion: VistaDeSuscripcion | null;
}

/**
 * La pasarela enchufada y la suscripción del negocio activo, para completar
 * `GET /tenants/mi-plan` (O2-RF6).
 *
 * Es una lectura de la base y nada más: no le pregunta a la pasarela. La
 * consulta la hacen todos los usuarios cada vez que abren la app, y lo que
 * sabemos de la pasarela ya lo mantienen al día el aviso de pago y la
 * sincronización diaria.
 */
export class ConsultarSuscripcionDelNegocioUseCase {
  constructor(
    private readonly suscripciones: SuscripcionRepository,
    private readonly pasarela: PasarelaDeCobroPort,
  ) {}

  async execute(): Promise<CobroConTarjetaDelNegocio> {
    const suscripcion = await this.suscripciones.buscarDelNegocioActual();
    return {
      pasarela: this.pasarela.nombre,
      suscripcion: suscripcion === null ? null : vistaDeSuscripcion(suscripcion),
    };
  }
}
