import { useId } from 'react'
import { Button } from './ui'

/**
 * EL AVISO DE QUE OTRA PESTAÑA SE CAMBIÓ DE LOCAL (#145 de la lista del 29-11).
 *
 * Tapa la pantalla entera a propósito: lo que esta pestaña muestra (la caja,
 * el stock, el carrito) es del local de antes, y sus pedidos ya salen con el
 * nuevo. Seguir vendiendo así es vender en un local creyendo que es otro. La
 * única salida es recargar, igual que cuando se cambia de local en la misma
 * pestaña.
 */
export function LocalCambiadoEnOtraPestana({ alRecargar }: { alRecargar: () => void }) {
  const tituloId = useId()

  return (
    <div className="anim-velo fixed inset-0 z-[60] grid place-items-center bg-tinta/30 p-4 backdrop-blur-[2px]">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby={tituloId}
        className="anim-panel w-full max-w-md rounded-2xl border border-linea bg-white p-6 shadow-[0_16px_48px_rgba(26,34,49,.14)]"
      >
        <h2 id={tituloId} className="text-base font-medium">
          Cambiaste de local en otra pestaña
        </h2>
        <p className="mt-2 text-sm leading-relaxed text-gris">
          Esta pestaña sigue mostrando el local de antes. Recárgala para seguir trabajando en el local que elegiste.
        </p>
        <div className="mt-5 flex justify-end">
          <Button type="button" autoFocus onClick={alRecargar}>
            Recargar
          </Button>
        </div>
      </div>
    </div>
  )
}
