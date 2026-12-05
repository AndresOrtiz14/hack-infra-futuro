import { HUECO, numerosDePagina } from '../lib/paginas'

/**
 * LOS BOTONES DE PÁGINA, AL PIE DE UNA LISTA QUE PIDE EL SERVIDOR.
 *
 * Anterior y Siguiente grandes, a la altura del dedo, y en pantalla ancha los
 * números (siempre siete lugares, ver `numerosDePagina`) para saltar a la
 * última o volver a la primera de un toque. En el celular los números no
 * caben con los dos botones: va "Página 3 de 43" entre ellos.
 *
 * Con una sola página no se dibuja nada.
 */
export function Paginas({
  pagina,
  paginas,
  onIr,
  className = 'border-t border-linea p-3 sm:justify-center',
}: {
  pagina: number
  paginas: number
  onIr: (pagina: number) => void
  className?: string
}) {
  if (paginas <= 1) return null
  const base =
    'min-h-11 rounded-lg border px-3 text-sm font-medium tabular-nums transition-colors disabled:cursor-not-allowed disabled:text-grisclaro'
  const comun = `${base} border-linea bg-white text-tinta hover:bg-bgsoft disabled:hover:bg-white`
  return (
    <nav aria-label="Páginas" className={`flex items-center justify-between gap-2 ${className}`}>
      <button type="button" className={comun} disabled={pagina <= 1} onClick={() => onIr(pagina - 1)}>
        Anterior
      </button>
      <p className="text-sm text-gris sm:hidden" aria-live="polite">
        Página {pagina} de {paginas}
      </p>
      <ol className="hidden items-center gap-1 sm:flex">
        {numerosDePagina(pagina, paginas).map((n, i) =>
          n === HUECO ? (
            <li key={`hueco-${i}`} aria-hidden="true" className="px-1 text-gris">
              {HUECO}
            </li>
          ) : (
            <li key={n}>
              <button
                type="button"
                aria-current={n === pagina ? 'page' : undefined}
                aria-label={`Página ${n}`}
                onClick={() => onIr(n)}
                className={
                  n === pagina
                    ? `${base} min-w-11 border-acento bg-acento text-white`
                    : `${comun} min-w-11`
                }
              >
                {n}
              </button>
            </li>
          ),
        )}
      </ol>
      <button type="button" className={comun} disabled={pagina >= paginas} onClick={() => onIr(pagina + 1)}>
        Siguiente
      </button>
    </nav>
  )
}
