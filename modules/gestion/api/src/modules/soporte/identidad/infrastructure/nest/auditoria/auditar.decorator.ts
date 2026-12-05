import { SetMetadata } from '@nestjs/common';
import type { ClaveAccionAuditoria } from '@modules/identidad/domain/value-objects/accion-auditoria.vo';

export const AUDITAR_KEY = 'auditar';

/** Lo que el interceptor le pasa a cada función del decorador: la request y lo que contestó. */
export interface ContextoDeAuditoria {
  params: Record<string, string>;
  // El cuerpo ya pasó por el ValidationPipe; se tipa suelto porque cada endpoint tiene el suyo.
  body: Record<string, unknown>;
  respuesta: unknown;
}

type DelContexto<T> = (contexto: ContextoDeAuditoria) => T;

export interface OpcionesDeAuditar {
  /**
   * Clave fina de lo que pasó ('caja.retiro'). Es lo que la pantalla traduce a
   * palabras. Puede depender del pedido cuando un mismo endpoint hace dos
   * cosas distintas (el pago de fiado: rebaja o pago por transferencia).
   */
  que: string | DelContexto<string>;
  /** Categoría gruesa del catálogo cerrado. */
  accion: ClaveAccionAuditoria;
  /** Qué tipo de objeto se tocó, en minúsculas ('cuenta', 'producto', 'cierre-caja'). */
  entidad: string;
  objetoId?: DelContexto<string | null | undefined>;
  detalle?: DelContexto<string>;
  /**
   * Los números que importan. NUNCA el cuerpo entero: ahí viaja la clave de
   * administrador cuando la acción la pide, y la bitácora no puede guardarla.
   */
  datos?: DelContexto<Record<string, unknown> | null>;
  /**
   * La identidad de esta acción cuando la pantalla manda una clave para no
   * duplicar (`claveDeRetiro`, `claveIdempotencia`): el reintento que el caso
   * de uso reconoce como "ya estaba" tampoco se anota dos veces.
   */
  claveUnica?: DelContexto<string | null | undefined>;
  /** Para anotar solo algunas llamadas del endpoint (la salida de stock, solo si es merma). */
  si?: DelContexto<boolean>;
}

/**
 * ANOTA EN LA BITÁCORA LO QUE HIZO ESTE ENDPOINT, si salió bien.
 *
 * Va junto a `@RequiereModulo` en las acciones que no tienen un evento de
 * dominio propio (sacar plata, ajustar stock). Lo que sí tiene evento lo anota
 * el suscriptor de eventos, y cada acción usa una sola de las dos formas.
 *
 * Lo escribe `AuditoriaInterceptor` (global): solo con respuesta 2xx, con la
 * persona y el local de la sesión, y si escribir falla, la acción sigue y queda
 * un error en el log. Una bitácora caída no puede dejar al cajero sin vender.
 */
export const Auditar = (opciones: OpcionesDeAuditar) => SetMetadata(AUDITAR_KEY, opciones);
