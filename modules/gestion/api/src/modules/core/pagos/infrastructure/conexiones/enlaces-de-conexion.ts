import { Injectable } from '@nestjs/common';
import { ClaveProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';

const API_URL_PUBLICA_POR_DEFECTO = 'http://localhost:3220/api';

/**
 * LAS DIRECCIONES DE LA CONEXIÓN: a dónde vuelve el proveedor y a dónde se
 * devuelve al dueño.
 *
 * `API_URL_PUBLICA` va CON el prefijo `/api` (en producción,
 * `https://api.higestio.com/api`), igual que en el cobro del plan. La vuelta
 * que se arma acá es la que hay que registrar, letra por letra, en la
 * aplicación de Mercado Pago: si no coincide exacto, Mercado Pago rechaza el
 * canje del código.
 */
@Injectable()
export class EnlacesDeConexion {
  /** ¿Hay una dirección pública de verdad? En producción, sin ella Mercado Pago no puede volver. */
  tieneDireccionPublica(): boolean {
    return (process.env.API_URL_PUBLICA ?? '').trim() !== '';
  }

  vueltaDeLaAutorizacion(proveedor: ClaveProveedorPos): string {
    return `${this.api()}/pagos-pos/conexiones/${proveedor}/vuelta`;
  }

  /** La pestaña Máquinas del front, con el resultado para que la pantalla lo cuente. */
  pestanaMaquinas(origen: string, resultado: 'ok' | 'error'): string {
    return `${origen}/configuracion?pestana=maquinas&conexion=${resultado}`;
  }

  private api(): string {
    const configurada = (process.env.API_URL_PUBLICA ?? '').trim();
    return (configurada === '' ? API_URL_PUBLICA_POR_DEFECTO : configurada).replace(/\/+$/, '');
  }
}
