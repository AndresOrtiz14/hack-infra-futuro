import { Injectable } from '@nestjs/common';
import { origenesPermitidos } from '../../../../../main-config';
import { OrigenesPermitidosPort } from '../../application/ports/origenes-permitidos.port';

/**
 * Los orígenes a los que se puede volver son los mismos que pueden hablar con
 * la API (`CORS_ORIGINS`, con su comodín de un nivel para el subdominio de
 * cada negocio).
 *
 * Con una diferencia a propósito: fuera de producción, sin `CORS_ORIGINS`, el
 * CORS acepta cualquier origen, pero acá se vuelve SOLO a `localhost`. Abierto
 * para hablar está bien en desarrollo; abierto para redirigir es un
 * redirector gratis.
 */
@Injectable()
export class OrigenesDelDespliegueAdapter implements OrigenesPermitidosPort {
  esPermitido(origen: string): boolean {
    let url: URL;
    try {
      url = new URL(origen);
    } catch {
      return false;
    }
    // Un origen y nada más: sin ruta, sin usuario, sin barra final.
    if (url.origin !== origen || (url.protocol !== 'https:' && url.protocol !== 'http:')) {
      return false;
    }

    const permitidos = origenesPermitidos();
    if (permitidos === true) {
      return url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    }
    if (permitidos === false) {
      return false;
    }
    return permitidos.some((permitido) =>
      typeof permitido === 'string' ? permitido === origen : permitido.test(origen),
    );
  }
}
