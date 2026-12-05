import { AsyncLocalStorage } from 'node:async_hooks';

/**
 * Usuario autenticado del request, vía AsyncLocalStorage. Mismo mecanismo que
 * `TenantContext`, en un almacén SEPARADO a propósito: agregarle un parámetro a
 * `TenantContext.run` habría roto sus doce llamados, y son dos cosas distintas
 * — el tenant siempre existe, el usuario puede no existir (rutas `@Public`,
 * crons, handlers del outbox que corren fuera de un request).
 *
 * Sirve para responder "¿quién hizo esta venta?", que hasta ahora no quedaba
 * registrado en ningún lado. Lo abre `AuthContextMiddleware` con el `usuarioId`
 * del token; los repositorios lo leen al guardar, igual que hacen con el tenant.
 *
 * Devuelve `null` fuera de un request: eso NO es un error, es el caso de los
 * procesos automáticos. Por eso la columna es nullable y nadie debe asumir que
 * siempre hay usuario.
 */
const almacen = new AsyncLocalStorage<{ usuarioId: string | null }>();

export const UsuarioContext = {
  /** Corre `fn` con ese usuario activo. `null` = proceso sin usuario. */
  run<T>(usuarioId: string | null, fn: () => T): T {
    return almacen.run({ usuarioId }, fn);
  },

  /** Usuario del request, o `null` si no hay scope (cron, outbox, arranque). */
  actual(): string | null {
    return almacen.getStore()?.usuarioId ?? null;
  },
};
