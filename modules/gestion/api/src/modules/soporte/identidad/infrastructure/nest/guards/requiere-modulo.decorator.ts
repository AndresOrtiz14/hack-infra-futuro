import { SetMetadata } from '@nestjs/common';
import type { ClaveModulo } from '@modules/identidad/domain/value-objects/modulo-sistema.vo';

export const MODULOS_REQUERIDOS_KEY = 'modulosRequeridos';

/**
 * Marca un controller (o un endpoint suelto) como propio de uno o más módulos.
 *
 * Se cumple con CUALQUIERA de los módulos listados, no con todos: hay endpoints
 * que sirven a varias pantallas. `/clientes`, por ejemplo, lo usa la pantalla de
 * Clientes pero también el POS al elegir a quién le vendo; exigir `clientes` a
 * secas dejaría al cajero sin poder facturar.
 *
 * El tipo es `ClaveModulo`, no `string`: un módulo mal escrito acá no fallaría
 * en runtime, simplemente nadie lo tendría nunca y el endpoint quedaría muerto
 * para todo el mundo salvo el admin. Mejor que no compile.
 */
export const RequiereModulo = (...modulos: ClaveModulo[]) =>
  SetMetadata(MODULOS_REQUERIDOS_KEY, modulos);

export const MODULO_LIBRE_KEY = 'moduloLibre';

/**
 * Declara que una ruta autenticada NO se gatea por módulo, a propósito.
 *
 * Es la contraparte de `@RequiereModulo`. `ModuloGuard` deniega por defecto:
 * una ruta autenticada que no declare ni uno ni otro devuelve 403. Antes el
 * default era permitir, así que el próximo controller que alguien escribiera
 * sin decorador quedaba abierto a cualquier usuario autenticado del tenant, y
 * nada lo avisaba: ni el typecheck, ni los tests, ni el CI.
 *
 * Que la excepción haya que escribirla es el punto: obliga a decir en voz alta
 * "esta ruta la protege otra cosa" (el `AdminGuard`, o que el dato sea del
 * propio usuario), en vez de que el silencio signifique acceso.
 */
export const ModuloLibre = () => SetMetadata(MODULO_LIBRE_KEY, true);

export const MODULO_DEL_NEGOCIO_KEY = 'moduloDelNegocio';

/** Lo que deja `@ModuloDelNegocio` en la ruta. */
export interface ModuloDelNegocioDeclarado {
  /** Con que el negocio use UNO de estos, pasa. */
  modulos: readonly ClaveModulo[];
  /** Si viene, solo se exige cuando el pedido lo cumple (el cuerpo trae cascos, por ejemplo). */
  si?: (pedido: { body?: unknown }) => boolean;
}

/**
 * EL NEGOCIO TIENE QUE TENER ENCENDIDO ESTE MÓDULO, se llegue con el permiso
 * que se llegue (29-11-2026, #156 y #32 de la lista).
 *
 * `@RequiereModulo('traspasos', 'inventario')` se cumple con cualquiera de los
 * dos: así el que recibe un traspaso con el permiso de Stock puede hacerlo.
 * Pero eso dejaba la API de Traspasos abierta con el módulo APAGADO, porque
 * Stock seguía encendido: apagarlo solo cambiaba la pantalla. Esto se suma a
 * `@RequiereModulo`, no lo reemplaza: la persona sigue entrando con cualquiera
 * de los suyos, y el negocio tiene que usar este. Vale también para el
 * administrador.
 */
export const ModuloDelNegocio = (...modulos: ClaveModulo[]) =>
  SetMetadata(MODULO_DEL_NEGOCIO_KEY, { modulos } satisfies ModuloDelNegocioDeclarado);

/**
 * Lo mismo, pero solo cuando el pedido lo pide: vender sigue abierto con
 * Envases apagado, y lo que se corta es el renglón del casco.
 */
export const ModuloDelNegocioSi = (modulo: ClaveModulo, si: (pedido: { body?: unknown }) => boolean) =>
  SetMetadata(MODULO_DEL_NEGOCIO_KEY, { modulos: [modulo], si } satisfies ModuloDelNegocioDeclarado);
