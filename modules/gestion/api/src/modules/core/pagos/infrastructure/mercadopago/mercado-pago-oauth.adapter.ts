import { Injectable, Logger } from '@nestjs/common';
import { AutorizacionConcedida, AutorizacionOAuthPort } from '../../domain/ports/autorizacion-oauth.port';
import { TokensOAuth } from '../../domain/value-objects/credencial-pos';
import {
  CredencialRechazadaException,
  ProveedorPosRechazoLaOperacionException,
} from '../../pagos.exceptions';
import { EnlacesDeConexion } from '../conexiones/enlaces-de-conexion';
import { MercadoPagoConfig } from './mercado-pago.config';
import { MercadoPagoAplicacionConfig } from './mercado-pago-aplicacion.config';
import { codigoDeError, llamarMercadoPago } from './http-mercado-pago';

/** Los códigos con que Mercado Pago dice "este code o refresh token ya no sirve". */
const PERMISO_QUE_YA_NO_SIRVE = new Set(['invalid_grant', 'expired_grant']);

/**
 * OAUTH DE MERCADO PAGO (developers: security/oauth/creation y renewal).
 *
 * - Ida: `auth.mercadopago.com/authorization` con `client_id`,
 *   `response_type=code`, `platform_id=mp`, `state` y `redirect_uri`.
 * - Vuelta: `POST /oauth/token` con `grant_type=authorization_code`. El `code`
 *   vale 10 minutos y el token 180 días.
 * - Renovar: `POST /oauth/token` con `grant_type=refresh_token`. Devuelve un
 *   refresh token NUEVO; el viejo ya no sirve.
 *
 * Sin PKCE: es opcional en Mercado Pago, y acá el canje lo hace el servidor con
 * el client secret, que nunca pasa por el navegador.
 */
@Injectable()
export class MercadoPagoOAuthAdapter implements AutorizacionOAuthPort {
  private readonly logger = new Logger(MercadoPagoOAuthAdapter.name);

  constructor(
    private readonly config: MercadoPagoConfig,
    private readonly aplicacion: MercadoPagoAplicacionConfig,
    private readonly enlaces: EnlacesDeConexion,
  ) {}

  disponible(): boolean {
    if (!this.aplicacion.tieneCredenciales()) {
      return false;
    }
    // En producción, sin dirección pública la vuelta apuntaría a localhost y
    // Mercado Pago la rechazaría: mejor "no disponible" que un botón roto.
    return process.env.NODE_ENV !== 'production' || this.enlaces.tieneDireccionPublica();
  }

  urlDeAutorizacion(estado: string): string {
    const parametros = new URLSearchParams({
      client_id: this.aplicacion.clientId,
      response_type: 'code',
      platform_id: 'mp',
      state: estado,
      redirect_uri: this.enlaces.vueltaDeLaAutorizacion('mercadopago'),
    });
    return `${this.aplicacion.urlDeAutorizacion}/authorization?${parametros.toString()}`;
  }

  async canjearCodigo(codigo: string, ahora: Date): Promise<AutorizacionConcedida> {
    const cuerpo = await this.pedirToken({
      grant_type: 'authorization_code',
      code: codigo,
      redirect_uri: this.enlaces.vueltaDeLaAutorizacion('mercadopago'),
    });
    const tokens = this.tokensDe(cuerpo, ahora);
    const userId = cuerpo['user_id'];
    if (typeof userId !== 'number' && typeof userId !== 'string') {
      throw new ProveedorPosRechazoLaOperacionException(
        'Mercado Pago no contó de qué cuenta es el permiso. Intenta conectar de nuevo.',
      );
    }
    return {
      tokens,
      cuentaProveedorId: String(userId),
      cuenta: await this.nombreDeLaCuenta(tokens.accessToken),
    };
  }

  async renovar(refreshToken: string, ahora: Date): Promise<TokensOAuth> {
    const cuerpo = await this.pedirToken({ grant_type: 'refresh_token', refresh_token: refreshToken });
    return this.tokensDe(cuerpo, ahora);
  }

  private async pedirToken(parametros: Record<string, string>): Promise<Record<string, unknown>> {
    const respuesta = await llamarMercadoPago(
      `${this.config.apiUrl}/oauth/token`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          client_id: this.aplicacion.clientId,
          client_secret: this.aplicacion.clientSecret,
          ...parametros,
        }),
      },
      this.config.timeoutMs,
    );
    if (respuesta.ok) {
      return respuesta.cuerpo;
    }

    const codigo = codigoDeError(respuesta.cuerpo);
    // Solo el status y el código: el pedido lleva el client secret y el code.
    this.logger.warn(`Mercado Pago rechazó ${parametros.grant_type} (${respuesta.status} ${codigo})`);
    if (PERMISO_QUE_YA_NO_SIRVE.has(codigo)) {
      throw new CredencialRechazadaException(
        'Mercado Pago',
        true,
        'El permiso de Mercado Pago venció o ya se usó. Vuelve a apretar "Conectar con Mercado Pago".',
      );
    }
    if (codigo === 'invalid_client' || codigo === 'unauthorized_client') {
      this.logger.error('Las credenciales de la aplicación de HiGestio en Mercado Pago no sirven (MERCADOPAGO_CLIENT_ID / _SECRET)');
      throw new ProveedorPosRechazoLaOperacionException(
        'La conexión con Mercado Pago no está bien configurada en HiGestio. Avísanos y lo revisamos.',
      );
    }
    throw new ProveedorPosRechazoLaOperacionException(
      'Mercado Pago no aceptó la conexión. Intenta de nuevo en un rato.',
    );
  }

  private tokensDe(cuerpo: Record<string, unknown>, ahora: Date): TokensOAuth {
    const accessToken = cuerpo['access_token'];
    if (typeof accessToken !== 'string' || accessToken === '') {
      throw new ProveedorPosRechazoLaOperacionException(
        'Mercado Pago respondió sin el permiso. Intenta conectar de nuevo.',
      );
    }
    const refreshToken = cuerpo['refresh_token'];
    const expiraEn = cuerpo['expires_in'];
    return {
      accessToken,
      refreshToken: typeof refreshToken === 'string' && refreshToken !== '' ? refreshToken : null,
      venceEl: typeof expiraEn === 'number' && expiraEn > 0 ? new Date(ahora.getTime() + expiraEn * 1_000) : null,
    };
  }

  /**
   * El correo (o el apodo) de la cuenta, para que el dueño la reconozca en la
   * pantalla. Si Mercado Pago no lo cuenta, la conexión igual sirve.
   */
  private async nombreDeLaCuenta(accessToken: string): Promise<string | null> {
    try {
      const respuesta = await llamarMercadoPago(
        `${this.config.apiUrl}/users/me`,
        { headers: { Authorization: `Bearer ${accessToken}`, Accept: 'application/json' } },
        this.config.timeoutMs,
      );
      if (!respuesta.ok) {
        return null;
      }
      for (const campo of ['email', 'nickname']) {
        const valor = respuesta.cuerpo[campo];
        if (typeof valor === 'string' && valor.trim() !== '') {
          return valor.trim().slice(0, 150);
        }
      }
      return null;
    } catch {
      return null;
    }
  }
}
