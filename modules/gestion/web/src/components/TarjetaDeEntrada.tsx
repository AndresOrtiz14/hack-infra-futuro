import type { ReactNode } from 'react'

/**
 * El armazón de las pantallas de ANTES de entrar: recuperar la clave, ponerse
 * una nueva, confirmar el correo.
 *
 * Existe porque son tres pantallas que aparecen en el peor momento posible
 * (alguien que no puede entrar a su propio sistema) y tienen que verse igual
 * que el login, o la persona duda de si sigue en el sitio correcto. Login y
 * Registro traen su propia copia de esta tarjeta desde antes; unificarlos es
 * una limpieza aparte que no vale mezclar acá.
 */
export function TarjetaDeEntrada({
  titulo,
  bajada,
  children,
  ancha = false,
}: {
  titulo: string
  bajada?: ReactNode
  children: ReactNode
  /** Para el formulario con dos campos de clave, que respira mejor. */
  ancha?: boolean
}) {
  return (
    <div className="grid min-h-full place-items-center bg-bgsoft p-6">
      <div
        className={`w-full ${ancha ? 'max-w-md' : 'max-w-sm'} rounded-2xl border border-linea bg-white p-8 shadow-[0_12px_40px_rgba(26,34,49,.08)]`}
      >
        <div className="mb-6 text-2xl font-semibold tracking-[-0.02em]">
          hi<span className="text-acento">gestio</span>
        </div>
        <h1 className="text-lg font-semibold">{titulo}</h1>
        {bajada && <p className="mb-6 mt-1 text-sm leading-relaxed text-gris">{bajada}</p>}
        {children}
      </div>
    </div>
  )
}

/** El mismo campo de texto del login, para que las cinco pantallas se vean iguales. */
export const CAMPO =
  'w-full rounded-lg border border-linea px-3 py-2.5 text-sm transition-colors placeholder:text-grisclaro hover:border-grisclaro focus:border-acento'

/** El mismo botón principal del login. */
export const BOTON =
  'w-full rounded-lg bg-acento py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:brightness-110 active:brightness-95 disabled:cursor-not-allowed disabled:bg-bgsoft disabled:text-grisclaro disabled:shadow-none'

/** Un aviso de error, con el rol para que el lector de pantalla lo anuncie. */
export function AvisoDeError({ children }: { children: ReactNode }) {
  return (
    <div
      role="alert"
      className="mb-4 rounded-lg border border-errorlinea bg-errorbg px-3 py-2 text-sm text-error"
    >
      {children}
    </div>
  )
}
