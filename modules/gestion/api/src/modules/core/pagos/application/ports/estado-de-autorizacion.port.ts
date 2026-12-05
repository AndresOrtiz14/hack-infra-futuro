import { ClaveProveedorPos } from '../../domain/value-objects/proveedor-pos.vo';

/** Lo que viaja firmado en el `state` de OAuth. Nada secreto. */
export interface DatosDeLaAutorizacion {
  negocioId: string;
  proveedor: ClaveProveedorPos;
  /** El origen del front desde donde se apretó "Conectar", ya validado. */
  origen: string;
  venceEl: Date;
}

export type LecturaDelEstado = { valido: true; datos: DatosDeLaAutorizacion } | { valido: false };

/**
 * EL `state` DE OAUTH, FIRMADO.
 *
 * La vuelta de Mercado Pago llega sin sesión: el navegador trae solo `code` y
 * `state`. Lo que diga el `state` decide en qué negocio se guardan los tokens
 * y a qué dirección se devuelve al dueño, así que no puede poder escribirlo
 * cualquiera: uno adulterado haría que un negocio guarde la cuenta de otro, o
 * mandaría al dueño a una página de afuera.
 */
export abstract class EstadoDeAutorizacionPort {
  abstract firmar(datos: DatosDeLaAutorizacion): string;

  /** `valido: false` si la firma no cuadra o el contenido no tiene forma. No mira la fecha. */
  abstract leer(estado: string): LecturaDelEstado;
}
