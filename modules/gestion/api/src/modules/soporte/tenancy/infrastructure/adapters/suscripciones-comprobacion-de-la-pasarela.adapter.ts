import { Injectable } from '@nestjs/common';
import { ComprobarLaPasarelaUseCase } from '@modules/suscripciones/application/comprobar-la-pasarela.use-case';
import { ComoQuedoLaPasarela, ComprobacionDeLaPasarelaPort } from '../../application/ports/comprobacion-de-la-pasarela.port';

/**
 * Cumple `ComprobacionDeLaPasarelaPort` con el módulo del cobro con tarjeta: el
 * único que sabe hablar con Flow.
 *
 * No abre contexto de negocio: la pregunta es de la instalación, no de un
 * negocio, y por eso solo la puede hacer la consola de la plataforma.
 */
@Injectable()
export class SuscripcionesComprobacionDeLaPasarelaAdapter extends ComprobacionDeLaPasarelaPort {
  constructor(private readonly comprobarLaPasarela: ComprobarLaPasarelaUseCase) {
    super();
  }

  comprobar(): Promise<ComoQuedoLaPasarela> {
    return this.comprobarLaPasarela.execute();
  }
}
