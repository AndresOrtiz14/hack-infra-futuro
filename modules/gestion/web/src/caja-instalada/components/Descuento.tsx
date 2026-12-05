import { useState, type FormEvent } from 'react'
import { Button, Modal } from '../../components/ui'
import { clp } from '../../lib/format'
import { porcentajeDelDescuento } from '../../lib/rastro-del-cajero'
import { descuentoPorPorcentaje, type Renglon } from '../lib/carrito'

/**
 * LA REBAJA A MANO DE UN RENGLÓN, en pesos o en %.
 *
 * La regla es la del mostrador (`lib/rastro-del-cajero`): hasta el tope del
 * negocio la da el cajero solo; más que eso, al cobrar se pide la clave de un
 * administrador y queda en la bitácora quién la autorizó.
 */
export function Descuento({
  renglon,
  tope,
  onAplicar,
  onClose,
}: {
  renglon: Renglon
  /** El % que el cajero da solo; `null` = sin tope. */
  tope: number | null
  onAplicar: (pesos: number) => void
  onClose: () => void
}) {
  const [enPorcentaje, setEnPorcentaje] = useState(false)
  const [texto, setTexto] = useState(renglon.descuento > 0 ? String(renglon.descuento) : '')
  const numero = texto === '' ? 0 : Number(texto.replace(',', '.'))
  const pesos = enPorcentaje ? descuentoPorPorcentaje(renglon, numero) : Math.round(numero) || 0
  const porcentaje = porcentajeDelDescuento({ ...renglon, descuento: pesos })
  const pasaElTope = tope !== null && porcentaje > tope

  function aplicar(e: FormEvent) {
    e.preventDefault()
    onAplicar(pesos)
  }

  return (
    <Modal open onClose={onClose} title={`Descuento a ${renglon.descripcion}`} sinPreguntarAlCerrar>
      <form onSubmit={aplicar} className="space-y-4">
        <div className="inline-flex rounded-[10px] border border-linea bg-bgsoft p-[3px]">
          {[false, true].map((pct) => (
            <button
              key={String(pct)}
              type="button"
              onClick={() => {
                setEnPorcentaje(pct)
                setTexto('')
              }}
              aria-pressed={enPorcentaje === pct}
              className={`h-9 rounded-lg px-4 text-sm font-semibold ${enPorcentaje === pct ? 'bg-white text-tinta shadow-[0_1px_2px_rgba(26,34,49,0.12)]' : 'text-gris'}`}
            >
              {pct ? 'En %' : 'En pesos'}
            </button>
          ))}
        </div>
        <input
          autoFocus
          inputMode="decimal"
          value={texto}
          onChange={(e) => setTexto(e.target.value.replace(enPorcentaje ? /[^\d,]/g : /\D/g, ''))}
          placeholder={enPorcentaje ? '10' : '400'}
          aria-label={enPorcentaje ? 'Descuento en porcentaje' : 'Descuento en pesos'}
          className="h-14 w-full rounded-[10px] border-[1.5px] border-acento px-4 font-mono text-2xl font-semibold outline-none!"
        />
        <p className="text-sm text-gris">
          Rebaja de <span className="font-mono text-tinta">{clp(pesos)}</span>
          {pesos > 0 && ` (${porcentaje.toLocaleString('es-CL')}%)`}
          {tope !== null && (pasaElTope ? `. Pasa del ${tope}%: al cobrar se pide la clave de un administrador.` : `. Hasta el ${tope}% lo das tú.`)}
        </p>
        <div className="flex justify-between gap-2 pt-1">
          {renglon.descuento > 0 ? (
            <Button type="button" variant="ghost" onClick={() => onAplicar(0)}>
              Quitar el descuento
            </Button>
          ) : (
            <span />
          )}
          <div className="flex gap-2">
            <Button type="button" variant="ghost" onClick={onClose}>
              Volver
            </Button>
            <Button type="submit">Aplicar</Button>
          </div>
        </div>
      </form>
    </Modal>
  )
}
