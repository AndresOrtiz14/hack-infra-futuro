import { createPortal } from 'react-dom'
import type { RenglonDelPapel } from '../lib/papel-provisorio'

/**
 * EL PAPEL DE LA VENTA SIN INTERNET (ver `lib/papel-provisorio.ts`), en la
 * misma térmica de 80 mm que el ticket. Va con el mismo `id="ticket"` porque
 * el CSS de impresión esconde todo lo demás; por eso la caja nunca monta este
 * y el `Ticket` a la vez.
 */
export function ComprobanteProvisorio({ renglones }: { renglones: RenglonDelPapel[] | null }) {
  if (renglones === null) return null
  return createPortal(
    <div id="ticket">
      {renglones.map((r, i) => {
        switch (r.tipo) {
          case 'titulo':
            return (
              <div key={i} style={{ textAlign: 'center', fontWeight: 700, fontSize: '13px' }}>
                {r.texto}
              </div>
            )
          case 'texto':
            return (
              <div key={i} style={{ textAlign: 'center', fontWeight: r.fuerte ? 700 : 400 }}>
                {r.texto}
              </div>
            )
          case 'par':
            return (
              <div key={i} style={{ display: 'flex', justifyContent: 'space-between', gap: '2mm', fontWeight: r.fuerte ? 700 : 400 }}>
                <span>{r.izquierda}</span>
                <span>{r.derecha}</span>
              </div>
            )
          case 'separador':
            return <div key={i} className="separador" />
        }
      })}
    </div>,
    document.body,
  )
}
