import { Injectable, Logger } from '@nestjs/common';
import { OAuth2Client } from 'google-auth-library';
import {
  IdentidadDeGoogle,
  IdentidadDeGooglePort,
} from '../../application/ports/identidad-de-google.port';

/**
 * LA VERIFICACIÓN DEL TOKEN DE GOOGLE.
 *
 * Es el único punto realmente delicado del login con Google, y por eso usa la
 * librería oficial en vez de leer el JWT a mano: hay que comprobar la firma
 * contra las claves públicas de Google (que ROTAN, así que hay que ir a
 * buscarlas y cachearlas), que el token venga de Google (`iss`), que sea PARA
 * NOSOTROS (`aud` igual a nuestro client id) y que no esté vencido.
 *
 * Saltarse el `aud` es el error clásico y no se nota nunca en las pruebas: sin
 * esa comprobación, un token legítimo de Google emitido para CUALQUIER otra
 * aplicación serviría para entrar acá. Cualquiera con una app propia podría
 * fabricar entradas válidas.
 *
 * SIN `GOOGLE_CLIENT_ID` el adaptador queda apagado y lo dice: el front no
 * muestra el botón, y si alguien igual golpea el endpoint recibe el mismo "no
 * pudimos entrar" de siempre. Prefiere no ofrecer la puerta antes que ofrecer
 * una que no valida nada.
 */
@Injectable()
export class GoogleIdentidadAdapter implements IdentidadDeGooglePort {
  private readonly clientId = process.env.GOOGLE_CLIENT_ID ?? '';
  private readonly cliente = new OAuth2Client();
  private readonly log = new Logger('LoginConGoogle');

  estaConfigurado(): boolean {
    return this.clientId !== '';
  }

  async verificar(idToken: string): Promise<IdentidadDeGoogle | null> {
    if (!this.estaConfigurado()) {
      return null;
    }
    try {
      const ticket = await this.cliente.verifyIdToken({
        idToken,
        // Sin esto, cualquier token de Google de cualquier app entraría.
        audience: this.clientId,
      });
      const datos = ticket.getPayload();
      if (datos?.email === undefined) {
        return null;
      }
      return { email: datos.email, emailVerificado: datos.email_verified === true };
    } catch (error) {
      // Un token vencido o mal firmado es lo normal cuando alguien reintenta
      // tarde: se registra en debug, no como error, para no llenar el log de
      // producción con ruido que no hay que atender.
      this.log.debug(`Token de Google rechazado: ${(error as Error).message}`);
      return null;
    }
  }
}
