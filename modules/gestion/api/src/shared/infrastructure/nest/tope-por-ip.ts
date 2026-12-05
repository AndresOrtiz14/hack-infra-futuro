import { applyDecorators, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';

/**
 * TOPES POR IP PARA LAS RUTAS QUE NO PIDEN SESIÓN.
 *
 * Una ruta `@Public()` la puede llamar cualquiera, todas las veces que quiera.
 * Ninguna de estas hace algo grave si se repite (la boleta se busca por un uuid
 * que no se adivina, los avisos se verifican con firma o preguntándole a la
 * pasarela), pero cada llamada cuesta una consulta a la base o una llamada al
 * proveedor, y sin tope un solo equipo las puede pedir de a miles.
 *
 * Cuentan por la IP de la persona, que sale de `SALTOS_DE_PROXY` en
 * `main-config.ts`: con la cuenta mal hecha, el tope sería de todos juntos.
 *
 * NO se apagan con `THROTTLE_OFF`: ese interruptor existe porque la suite hace
 * decenas de ingresos seguidos, y estos números están lejos de lo que una suite
 * pide a estas rutas.
 */

/** Un minuto, la ventana de todos los topes de acá. */
const UN_MINUTO = 60_000;

/**
 * LOS AVISOS DE LAS PASARELAS (Mercado Pago, Flow): holgado a propósito.
 *
 * Llegan de unas pocas IP del proveedor y en ráfagas: cuando se recuperan de
 * una caída reintentan todo lo pendiente de una vez. Un aviso cortado con 429
 * vuelve a intentarse, pero tarde, y mientras tanto el cobro queda sin
 * confirmar en la caja.
 */
export const AVISOS_DE_PASARELA_POR_MINUTO = 120;

/**
 * La boleta pública y las vueltas del navegador desde la pasarela: las pide
 * una persona, de a una. Treinta por minuto es mucho más de lo que alguien
 * escaneando su boleta va a pedir, y corta a quien recorre identificadores.
 */
export const CONSULTAS_PUBLICAS_POR_MINUTO = 30;

/**
 * BUSCAR LA BOLETA CON LOS DATOS DEL PAPEL (RUT del negocio, folio, fecha y
 * total). Más corto que la consulta por enlace a propósito: el RUT de un
 * negocio es público y el folio es correlativo, así que lo único que protege
 * la boleta ajena es el monto exacto. Diez por minuto le sobran a quien tiene
 * su papel en la mano (se equivoca un par de veces y acierta), y vuelven
 * inútil recorrer montos: adivinar el total de una boleta ajena tomaría horas
 * por cada folio.
 */
export const BUSQUEDAS_DE_BOLETA_POR_MINUTO = 10;

/** El healthcheck: lo pide Railway al desplegar y nadie más lo necesita seguido. */
export const SALUD_POR_MINUTO = 120;

/** Tope de pedidos por minuto por IP en una ruta. */
export function TopePorIp(porMinuto: number): MethodDecorator & ClassDecorator {
  return applyDecorators(UseGuards(ThrottlerGuard), Throttle({ default: { limit: porMinuto, ttl: UN_MINUTO } }));
}
