import { Button } from './ui'
import { laPreguntaDelPrecio, type PrecioPorConfirmar } from '../lib/precio-fuera-de-rango'

/**
 * "¿$229.002.290? Antes era $22.900." pegado debajo del precio, antes de
 * guardar (ver `lib/precio-fuera-de-rango`).
 *
 * Va adentro del formulario y no en otra ventana encima: la persona está
 * mirando el precio que escribió, y la pregunta le queda al lado del número.
 *
 * "Corregir" es la salida fácil y se lleva el foco: el Enter que viene de
 * corrido (el mismo que guardó el cero de más) vuelve al precio, no guarda.
 * Para guardar igual hay que ir a "Sí, guardar" a propósito.
 */
export function PreguntaDelPrecio({
  pregunta,
  onCorregir,
  onGuardar,
  guardando = false,
}: {
  pregunta: PrecioPorConfirmar
  onCorregir: () => void
  onGuardar: () => void
  guardando?: boolean
}) {
  return (
    <div role="alert" className="rounded-lg border border-alertalinea bg-alertabg p-3">
      <p className="text-sm font-medium text-alerta">{laPreguntaDelPrecio(pregunta)}</p>
      <div className="mt-2 flex flex-wrap gap-2">
        <Button type="button" autoFocus onClick={onCorregir}>
          Corregir
        </Button>
        <Button type="button" variant="ghost" onClick={onGuardar} disabled={guardando}>
          Sí, guardar
        </Button>
      </div>
    </div>
  )
}
