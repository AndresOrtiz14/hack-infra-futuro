import {
  ComprobacionDeLaPasarela,
  InscripcionPreparada,
  PagoNotificado,
  PasarelaDeCobroPort,
  ResultadoDeInscripcion,
  ResultadoDelCargo,
  SuscripcionExterna,
} from '../../application/ports/pasarela-de-cobro.port';
import { PasarelaApagadaException } from '../../suscripciones.exceptions';

/**
 * LA PASARELA DE PRODUCCIÓN MIENTRAS NO HAYA CUENTA EN FLOW (O3-RF1, D2).
 *
 * No cobra nada y lo dice: todo termina en `PASARELA_APAGADA` (409), que el
 * front convierte en "escríbenos a contacto@higestio.com" (O3-CA5). Los casos
 * de uso ya cortan antes de llegar acá; esto es la red por si alguno no lo hace.
 */
export class PasarelaApagadaAdapter extends PasarelaDeCobroPort {
  readonly nombre = 'apagada' as const;

  registrarCliente(): Promise<string> {
    return Promise.reject(new PasarelaApagadaException());
  }

  prepararInscripcion(): Promise<InscripcionPreparada> {
    return Promise.reject(new PasarelaApagadaException());
  }

  resultadoDeInscripcion(): Promise<ResultadoDeInscripcion> {
    return Promise.reject(new PasarelaApagadaException());
  }

  crearSuscripcion(): Promise<SuscripcionExterna> {
    return Promise.reject(new PasarelaApagadaException());
  }

  suscripcionVivaDelCliente(): Promise<SuscripcionExterna | null> {
    return Promise.reject(new PasarelaApagadaException());
  }

  consultarSuscripcion(): Promise<SuscripcionExterna> {
    return Promise.reject(new PasarelaApagadaException());
  }

  consultarPago(): Promise<PagoNotificado> {
    return Promise.reject(new PasarelaApagadaException());
  }

  cancelarAlFinDelPeriodo(): Promise<SuscripcionExterna> {
    return Promise.reject(new PasarelaApagadaException());
  }

  cobrarAlInstante(): Promise<ResultadoDelCargo> {
    return Promise.reject(new PasarelaApagadaException());
  }

  fijarAdicionales(): Promise<void> {
    return Promise.reject(new PasarelaApagadaException());
  }

  /** No hay llaves que comprobar: apagada no habla con nadie. */
  comprobarLlaves(): Promise<ComprobacionDeLaPasarela> {
    return Promise.resolve({
      llavesFirman: null,
      ambiente: null,
      detalle: 'La pasarela está apagada: nadie puede pagar con tarjeta y no hay llaves que comprobar.',
    });
  }
}
