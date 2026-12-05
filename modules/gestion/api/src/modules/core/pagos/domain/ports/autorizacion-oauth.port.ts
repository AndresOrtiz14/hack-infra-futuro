import { ProveedorPos } from '../value-objects/proveedor-pos.vo';
import { TokensOAuth } from '../value-objects/credencial-pos';

/** Lo que devuelve el proveedor cuando el dueño autorizó. */
export interface AutorizacionConcedida {
  tokens: TokensOAuth;
  /** El id de la cuenta que autorizó (el `user_id` de Mercado Pago). */
  cuentaProveedorId: string;
  /** Cómo la reconoce el dueño, si el proveedor lo cuenta. */
  cuenta: string | null;
}

/**
 * CONECTAR CON UN BOTÓN (M2-RF2): el flujo OAuth de un proveedor.
 *
 * El dueño va al proveedor, autoriza, y vuelve con un `code` que se cambia por
 * tokens. El `estado` viaja de ida y vuelta sin tocarse: es lo que dice de qué
 * negocio es la vuelta y a qué pantalla regresar.
 */
export abstract class AutorizacionOAuthPort {
  /**
   * ¿Se puede ofrecer? Mercado Pago necesita las credenciales de la aplicación
   * de HiGestio; sin ellas aparece "no disponible" y el resto funciona.
   */
  abstract disponible(): boolean;

  /** A dónde mandar al dueño para que autorice. */
  abstract urlDeAutorizacion(estado: string): string;

  /**
   * Cambia el `code` de la vuelta por tokens. Lanza
   * `CredencialRechazadaException` si el proveedor no lo acepta (código
   * vencido o ya usado) y `ProveedorPosNoRespondeException` si no contesta.
   */
  abstract canjearCodigo(codigo: string, ahora: Date): Promise<AutorizacionConcedida>;

  /**
   * Renueva con el refresh token. El proveedor devuelve un refresh token NUEVO
   * y el viejo deja de servir. Lanza `CredencialRechazadaException` con
   * `definitiva` cuando ya no hay cómo renovar.
   */
  abstract renovar(refreshToken: string, ahora: Date): Promise<TokensOAuth>;
}

/** Resuelve el flujo OAuth de cada proveedor que se conecta con un botón. */
export abstract class CatalogoDeAutorizaciones {
  abstract para(proveedor: ProveedorPos): AutorizacionOAuthPort;
}
