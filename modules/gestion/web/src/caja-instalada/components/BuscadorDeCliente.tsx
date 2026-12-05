import { useMemo, useState } from 'react'
import type { Cliente } from '../../api/clientes'
import { buscarClientes } from '../lib/clientes'
import { clp } from '../../lib/format'
import { formatearRut } from '../../lib/rut'

/**
 * A QUIÉN SE LE VENDE: se escribe el nombre, el RUT o el teléfono y se elige
 * de la lista corta. Es el mismo buscador del mostrador del sistema (allá vive
 * adentro de `POS.tsx`): el elegido queda como una ficha con "Cambiar", para
 * que se vea claro a quién se le está fiando o facturando.
 */
export function BuscadorDeCliente({
  clientes,
  elegidoId,
  onElegir,
  deudaDe,
  pregunta,
  autoFocus = false,
}: {
  clientes: Cliente[]
  elegidoId: string
  onElegir: (id: string) => void
  deudaDe: (id: string) => number
  pregunta: string
  autoFocus?: boolean
}) {
  const [texto, setTexto] = useState('')
  const [abierto, setAbierto] = useState(false)
  const elegido = clientes.find((c) => c.id === elegidoId) ?? null
  const candidatos = useMemo(() => buscarClientes(clientes, texto).slice(0, 8), [clientes, texto])

  if (elegido !== null && !abierto) {
    const debe = deudaDe(elegido.id)
    return (
      <div className="flex items-center justify-between gap-2 rounded-[10px] border border-linea bg-bgsoft px-4 py-2.5">
        <div className="min-w-0">
          <div className="truncate text-[15px] font-semibold">{elegido.nombre}</div>
          <div className="text-[13px] text-gris">
            {elegido.rut ? formatearRut(elegido.rut) : 'sin RUT'}
            {debe > 0 ? ` · debe ${clp(debe)}` : ''}
          </div>
        </div>
        <button
          type="button"
          onClick={() => {
            setAbierto(true)
            setTexto('')
          }}
          className="min-h-11 shrink-0 px-2 text-sm font-semibold text-acento"
        >
          Cambiar
        </button>
      </div>
    )
  }

  return (
    <div className="relative">
      <input
        autoFocus={autoFocus || abierto}
        value={texto}
        onChange={(e) => {
          setTexto(e.target.value)
          setAbierto(true)
        }}
        onFocus={() => setAbierto(true)}
        // Enter no cobra mientras se busca: elige al primero de la lista.
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault()
            const primero = candidatos[0]
            if (primero) {
              onElegir(primero.id)
              setAbierto(false)
              setTexto('')
            }
          }
        }}
        placeholder={pregunta}
        aria-label={pregunta}
        className="h-12 w-full rounded-[10px] border border-linea px-4 text-[15px] placeholder:text-grisclaro focus:border-acento focus:outline-none"
      />
      {abierto && (
        <div className="absolute inset-x-0 z-20 mt-1 max-h-64 overflow-y-auto rounded-[10px] border border-linea bg-white shadow-lg">
          {candidatos.length === 0 ? (
            <div className="px-4 py-3 text-sm text-gris">Nadie calza con "{texto}". Cárgalo en Clientes, en el sistema.</div>
          ) : (
            candidatos.map((c) => {
              const debe = deudaDe(c.id)
              return (
                <button
                  key={c.id}
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    onElegir(c.id)
                    setAbierto(false)
                    setTexto('')
                  }}
                  className="flex w-full items-center justify-between gap-2 px-4 py-2.5 text-left hover:bg-bgsoft"
                >
                  <span className="min-w-0">
                    <span className="block truncate text-[15px]">{c.nombre}</span>
                    <span className="block text-[13px] text-gris">
                      {c.rut ? formatearRut(c.rut) : ''}
                      {c.telefono ? ` · ${c.telefono}` : ''}
                    </span>
                  </span>
                  {debe > 0 && <span className="shrink-0 text-[13px] text-alerta">debe {clp(debe)}</span>}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
