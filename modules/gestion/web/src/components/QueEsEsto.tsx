import { useId, useState } from 'react'
import { QUE_ES, type TerminoDelSii } from '../lib/que-es-esto'

/**
 * "¿QUÉ ES ESTO?" AL LADO DE LA PALABRA (19-10-2026). Cerrado por defecto para
 * no estorbarle a quien ya sabe; abierto, dos o tres frases y nada más.
 */
export function QueEsEsto({ termino, className = '' }: { termino: TerminoDelSii; className?: string }) {
  const [abierto, setAbierto] = useState(false)
  const id = useId()
  const { titulo, texto } = QUE_ES[termino]
  return (
    <div className={className}>
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        aria-controls={id}
        className="inline-flex min-h-11 items-center text-sm font-medium text-acento hover:underline"
      >
        {abierto ? 'Ocultar' : `¿${titulo}?`}
      </button>
      {abierto && (
        <p id={id} className="mt-1 rounded-lg bg-bgsoft p-3 text-sm leading-relaxed text-tinta">
          {texto}
        </p>
      )}
    </div>
  )
}
