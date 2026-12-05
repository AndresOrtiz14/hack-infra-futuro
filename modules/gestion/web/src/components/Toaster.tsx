import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { onToast, sumarAviso, type ToastMsg } from '../lib/toast'
import { TextoConCorreo } from './TextoConCorreo'

/**
 * CUÁNTO DURA UN AVISO.
 *
 * Antes todos duraban 3,5 segundos, largos o cortos, buenos o malos. Un error de
 * dos líneas se iba antes de terminar de leerlo, y quien lee despacio (o estaba
 * mirando el formulario y no la esquina de arriba) se quedaba sin saber qué
 * pasó. Ahora:
 *
 * - Los de éxito duran 5 segundos como piso y crecen con el largo (unos 80 ms
 *   por carácter): "Pan Hallulla guardado" se va rápido; una frase larga espera.
 * - Los de error SE QUEDAN hasta que la persona los cierra con la ×, o hasta 15
 *   segundos si sigue trabajando. Un error que desaparece solo es un error que
 *   nadie leyó.
 */
const PISO_MS = 5000
const POR_CARACTER_MS = 80
const TOPE_ERROR_MS = 15000

/**
 * El aviso que deshace algo espera más: hay que leerlo, darse cuenta de que se
 * vació la cuenta equivocada y llegar con el dedo al botón. Con 6 segundos el
 * botón se iba justo cuando el cajero levantaba la vista de la balanza.
 */
const PISO_DESHACER_MS = 10000

export function duracionDe(t: ToastMsg): number {
  const largo = PISO_MS + t.text.length * POR_CARACTER_MS
  if (t.tone === 'error') return Math.max(largo, TOPE_ERROR_MS)
  if (t.accion && 'alTocar' in t.accion) return Math.max(Math.min(largo, 12000), PISO_DESHACER_MS)
  return Math.min(largo, 12000)
}

export function Toaster() {
  const [toasts, setToasts] = useState<ToastMsg[]>([])

  useEffect(
    () =>
      onToast((t) => {
        // Sin repetir: si el mismo aviso ya está a la vista, no se apila otro.
        // El cierre se programa igual: si no se agregó, no encuentra nada.
        setToasts((prev) => sumarAviso(prev, t))
        setTimeout(() => {
          setToasts((prev) => prev.filter((x) => x.id !== t.id))
        }, duracionDe(t))
      }),
    [],
  )

  const cerrar = (id: number) => setToasts((prev) => prev.filter((x) => x.id !== id))

  if (toasts.length === 0) return null

  return (
    <div
      className="fixed left-1/2 top-4 z-[60] flex w-[min(92vw,34rem)] -translate-x-1/2 flex-col items-center gap-2"
      aria-live="polite"
    >
      {toasts.map((t) => (
        <div
          key={t.id}
          role={t.tone === 'error' ? 'alert' : 'status'}
          className={`anim-aviso flex max-w-full items-start gap-3 rounded-2xl px-4 py-3 text-[0.9375rem] font-medium leading-snug shadow-[0_10px_30px_rgba(26,34,49,.12)] ${
            t.tone === 'ok'
              ? 'border border-oklinea bg-okbg text-ok'
              : 'border border-errorlinea bg-errorbg text-error'
          }`}
        >
          {/* Cuando el aviso pide que nos escriban, la dirección se toca y abre
              el correo armado (ver `api/errores.ts`). */}
          <span className="min-w-0 flex-1 break-words">
            <TextoConCorreo texto={t.text} />
          </span>
          {/* EL AVISO QUE DICE DÓNDE SE ARREGLA LLEVA HASTA AHÍ. Hoy es el del
              plan vencido: sin el botón, la persona leía "activa tu plan" y
              tenía que ir a buscar dónde. */}
          {t.accion && 'a' in t.accion && (
            <Link
              to={t.accion.a}
              onClick={() => cerrar(t.id)}
              className="-my-1 inline-flex min-h-10 shrink-0 items-center self-center rounded-lg bg-white px-3 text-sm font-semibold text-tinta shadow-sm ring-1 ring-inset ring-linea transition-colors hover:bg-bgsoft"
            >
              {t.accion.texto}
            </Link>
          )}
          {/* EL AVISO QUE DESHACE: el botón hace lo suyo ahí mismo y el aviso se
              cierra, para que no quede un segundo botón que vuelva a hacerlo. */}
          {t.accion && 'alTocar' in t.accion && (
            <button
              type="button"
              onClick={() => {
                cerrar(t.id)
                if (t.accion && 'alTocar' in t.accion) t.accion.alTocar()
              }}
              className="-my-1.5 inline-flex min-h-11 shrink-0 items-center self-center rounded-lg bg-white px-4 text-sm font-semibold text-tinta shadow-sm ring-1 ring-inset ring-linea transition-colors hover:bg-bgsoft"
            >
              {t.accion.texto}
            </button>
          )}
          <button
            type="button"
            onClick={() => cerrar(t.id)}
            aria-label="Cerrar el aviso"
            className="-my-2 -mr-2 grid h-11 w-11 shrink-0 place-items-center rounded-full text-current opacity-70 transition-opacity hover:opacity-100"
          >
            ×
          </button>
        </div>
      ))}
    </div>
  )
}
