import type { ReactNode } from 'react'
import { FondoAlmacen } from './FondoAlmacen'

/**
 * LA PORTADA DE ENTRAR (24-11-2026, como la del restaurant): el almacén
 * dibujado fijo detrás de todo y la tarjeta del login encima. Lo que se pone
 * adentro lleva `fe-hoja` para que en el celular pierda su marco.
 *
 * - En el computador y la tablet acostada, la tarjeta flota en el centro.
 * - En el celular (menos de 760 de ancho) el 40 % de arriba es de la escena y
 *   el formulario es una hoja blanca que sube desde el borde de abajo.
 * - En la tablet parada la escena es más alta y la tarjeta flota debajo.
 *
 * Lo hace `portada-de-entrar.css` con `fe-portada`, `fe-hueco` y `fe-cuerpo`,
 * que en el computador no existen (`display: contents`).
 */
export function PortadaDeEntrar({ children }: { children: ReactNode }) {
  return (
    <div className="fe-portada relative flex min-h-full flex-col bg-bgsoft">
      <FondoAlmacen />
      <div className="fe-hueco" aria-hidden="true" />
      <div className="fe-cuerpo">
        <div className="fe-centro relative z-[1] flex flex-1 items-center justify-center p-6">{children}</div>
      </div>
    </div>
  )
}
