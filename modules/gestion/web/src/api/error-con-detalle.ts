/**
 * EL STATUS Y EL CÓDIGO DE UN ERROR DEL SERVIDOR, para la pantalla que tiene que
 * distinguir un caso de otro.
 *
 * El cliente convierte cada respuesta fallida en un `Error` con una frase para
 * la persona, y eso alcanza para casi todo. Pero hay pantallas que necesitan
 * saber QUÉ contestó el servidor para decidir qué ofrecer: la pasarela apagada
 * (409 `PASARELA_APAGADA`) muestra el correo en vez del botón de pagar, y un
 * cambio de plan que el backend todavía no sabe hacer (404) ofrece cancelar y
 * contratar el otro. Leer eso del texto del mensaje sería adivinar.
 *
 * Va aparte y sin importar nada porque lo usa `client.ts`.
 */

export interface DetalleDelError {
  status: number | null
  codigo: string | null
}

/** Le pega al error el status y el código con que contestó el servidor. */
export function conDetalle<E extends Error>(error: E, status: number, codigo: string | null): E {
  return Object.assign(error, { status, codigo })
}

/** Lee el status y el código de cualquier cosa que haya lanzado un pedido. */
export function detalleDelError(e: unknown): DetalleDelError {
  if (typeof e !== 'object' || e === null) return { status: null, codigo: null }
  const { status, codigo } = e as { status?: unknown; codigo?: unknown }
  return {
    status: typeof status === 'number' ? status : null,
    codigo: typeof codigo === 'string' ? codigo : null,
  }
}

/**
 * ¿El backend no tiene esa ruta? Un 404 SIN código es el de Nest para una
 * dirección que no existe; un 404 CON código es una regla del negocio ("no
 * encontramos esa suscripción") y no se confunde con el otro.
 */
export function rutaQueNoExiste(e: unknown): boolean {
  const { status, codigo } = detalleDelError(e)
  return status === 404 && codigo === null
}
