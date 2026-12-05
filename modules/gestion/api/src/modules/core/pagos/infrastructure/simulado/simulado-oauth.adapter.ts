import { randomUUID } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { AutorizacionConcedida, AutorizacionOAuthPort } from '../../domain/ports/autorizacion-oauth.port';
import { TokensOAuth } from '../../domain/value-objects/credencial-pos';
import { CredencialRechazadaException } from '../../pagos.exceptions';
import { EnlacesDeConexion } from '../conexiones/enlaces-de-conexion';

/** El `code` con que vuelve la autorización simulada. Cualquier otro se rechaza. */
export const CODIGO_SIMULADO = 'codigo-simulado';

/** El token simulado dura lo mismo que el de Mercado Pago. */
const DURACION_DEL_TOKEN_MS = 180 * 24 * 60 * 60 * 1_000;

/**
 * EL MERCADO PAGO DE MENTIRA, PARA CONECTAR SIN CUENTA NI INTERNET.
 *
 * Hace el mismo viaje que el de verdad: "autorizar" devuelve una dirección que
 * vuelve directo a la vuelta de HiGestio con un código, y la vuelta lo canjea
 * por tokens. Así el front y los tests recorren el camino completo sin salir a
 * la red.
 *
 * Imita lo que importa de Mercado Pago: cada renovación entrega un refresh
 * token nuevo y el viejo deja de servir.
 *
 * No se ofrece en producción: una máquina simulada aprueba todo, y un negocio
 * real que la conecte por error vendería con boleta sin cobrar.
 */
@Injectable()
export class SimuladoOAuthAdapter implements AutorizacionOAuthPort {
  private readonly refreshTokensVigentes = new Set<string>();

  constructor(private readonly enlaces: EnlacesDeConexion) {}

  disponible(): boolean {
    return process.env.NODE_ENV !== 'production';
  }

  urlDeAutorizacion(estado: string): string {
    const parametros = new URLSearchParams({ code: CODIGO_SIMULADO, state: estado });
    return `${this.enlaces.vueltaDeLaAutorizacion('simulado')}?${parametros.toString()}`;
  }

  canjearCodigo(codigo: string, ahora: Date): Promise<AutorizacionConcedida> {
    if (codigo !== CODIGO_SIMULADO) {
      return Promise.reject(new CredencialRechazadaException('la máquina simulada', true));
    }
    return Promise.resolve({
      tokens: this.tokensNuevos(ahora),
      cuentaProveedorId: 'cuenta-simulada',
      cuenta: 'Cuenta simulada',
    });
  }

  renovar(refreshToken: string, ahora: Date): Promise<TokensOAuth> {
    if (!this.refreshTokensVigentes.delete(refreshToken)) {
      return Promise.reject(new CredencialRechazadaException('la máquina simulada', true));
    }
    return Promise.resolve(this.tokensNuevos(ahora));
  }

  private tokensNuevos(ahora: Date): TokensOAuth {
    const refreshToken = `SIM-RT-${randomUUID()}`;
    this.refreshTokensVigentes.add(refreshToken);
    return {
      accessToken: `SIM-AT-${randomUUID()}`,
      refreshToken,
      venceEl: new Date(ahora.getTime() + DURACION_DEL_TOKEN_MS),
    };
  }
}
