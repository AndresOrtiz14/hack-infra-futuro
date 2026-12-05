import { SetMetadata } from '@nestjs/common';

export const PROPIO_USUARIO_KEY = 'propioUsuario';

/**
 * Marca una ruta que cualquier usuario autenticado puede usar SOBRE SÍ MISMO,
 * aunque el controller entero esté detrás de `AdminGuard`.
 *
 * Existe para que el default siga siendo "solo el administrador": la excepción
 * queda escrita en la ruta y una ruta nueva que se olvide del decorador nace
 * cerrada, no abierta. La ruta marcada tiene que sacar el id del token
 * (`request.user`), nunca de un parámetro, o esto se convierte en un permiso
 * para operar sobre la cuenta de otro.
 */
export const PropioUsuario = () => SetMetadata(PROPIO_USUARIO_KEY, true);
