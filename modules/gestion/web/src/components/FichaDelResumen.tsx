import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { Card } from './ui'

/**
 * UNA FICHA DE ARRIBA DEL RESUMEN QUE LLEVA A SU PANTALLA (04-11-2026): las
 * ventas de hoy y las boletas a Mis ventas, el cajón a Caja, los gastos a
 * Gastos. Parecían botones y no llevaban a ningún lado.
 *
 * El enlace es el título, y se estira para cubrir toda la ficha (el `after`):
 * así se toca en cualquier parte, y lo que la ficha trae adentro con su propio
 * enlace (el "Ir a Productos" de lo que quedó) sigue andando por encima, en vez
 * de quedar un enlace dentro de otro, que el navegador no permite.
 *
 * Sin permiso para esa pantalla (`a` en null) la ficha es la de siempre, sin
 * enlace: no se ofrece una puerta que no abre.
 */
export function FichaDelResumen({ titulo, a, children }: { titulo: ReactNode; a: string | null; children: ReactNode }) {
  if (a === null) {
    return (
      <Card className="p-5">
        <div className="text-sm text-gris">{titulo}</div>
        {children}
      </Card>
    )
  }
  return (
    <Card className="relative p-5 transition-colors hover:border-acento/50 has-[a:focus-visible]:ring-2 has-[a:focus-visible]:ring-acento">
      <Link
        to={a}
        className="group flex items-start justify-between gap-2 text-sm text-gris outline-none after:absolute after:inset-0 after:z-[1] after:rounded-xl after:content-[''] hover:text-tinta"
      >
        <span>{titulo}</span>
        <svg
          viewBox="0 0 16 16"
          aria-hidden
          fill="none"
          stroke="currentColor"
          strokeWidth={1.75}
          strokeLinecap="round"
          strokeLinejoin="round"
          className="mt-0.5 size-4 shrink-0 text-grisclaro transition-colors group-hover:text-acento"
        >
          <path d="m6 3.5 4.5 4.5L6 12.5" />
        </svg>
      </Link>
      {children}
    </Card>
  )
}
