import { type CSSProperties, type ReactNode } from 'react'
import { useALaVista } from './Aparece'

/**
 * LAS PIEZAS CON LA PERSONALIDAD DE LA VITRINA (19-09-2026).
 *
 * Todas salen del mismo objeto: la boleta de la térmica. Es lo que ya usa la
 * marca en Instagram, y lo único que ninguna página hecha con un generador va
 * a tener, porque es nuestro: el papel, la letra de máquina, el sello de goma y
 * los rodillos de la caja registradora. Los estilos y las animaciones viven en
 * `index.css`; acá solo se arman.
 *
 * LA BOLETA LA ELIGIÓ DANILO en el laboratorio (19-09-2026): por dentro, la A,
 * que es la que imprime hoy el sistema (encabezado al centro, guiones entre
 * partes, el monto a la derecha); el papel, el 6, que se curva.
 */

/**
 * El papel de la térmica: corte recto, un filo tenue y las puntas de abajo
 * levantadas (ver `.papel` en `index.css`). La capa aislada es para que las
 * sombras de las puntas queden detrás del papel y delante de la página.
 */
export function Papel({
  children,
  className = '',
  claseExterna = '',
  style,
}: {
  children: ReactNode
  className?: string
  /** Para la capa de afuera: `flex-1` cuando el papel tiene que llenar el alto de su columna. */
  claseExterna?: string
  style?: CSSProperties
}) {
  return (
    <div className={`isolate flex flex-col ${claseExterna}`}>
      <div className={`papel flex-1 ${className}`} style={style}>
        {children}
      </div>
    </div>
  )
}

/**
 * El sello de goma. Cae cuando el bloque que lo contiene entra en pantalla
 * (la clase `a-la-vista` la pone `Aparece`). Dice lo que pasó en el local,
 * "RECIBIDO", "CUADRA", y NUNCA imita el timbre del SII: eso sería dibujar un
 * documento tributario que no existe.
 */
export function Sello({ texto, className = '' }: { texto: string; className?: string }) {
  return (
    <span aria-hidden className={`sello ${className}`}>
      {texto}
    </span>
  )
}

/** Dos vueltas de 0 a 9: el rodillo baja hasta su número en la segunda. */
const VUELTAS = [...'01234567890123456789']

/**
 * UN NÚMERO EN RODILLOS DE CAJA REGISTRADORA.
 *
 * Cada dígito gira hasta su valor cuando el número entra en pantalla, los de
 * la derecha un poco después. Lo que no es dígito (el signo peso, los puntos,
 * los dos puntos de la hora) queda quieto.
 *
 * NUNCA PARA LOS PRECIOS DE LOS PLANES. Un precio se muestra entero desde el
 * primer instante (ver la sección de precios): quien lo lee mientras gira se
 * lleva un número equivocado.
 *
 * El número de verdad va escrito aparte para el lector de pantalla, que si no
 * leería las veinte cifras de cada rodillo.
 */
export function Rodillo({ valor, className = '' }: { valor: string; className?: string }) {
  const { ref, visto } = useALaVista<HTMLSpanElement>()
  let orden = 0
  return (
    <span ref={ref} className={`inline-flex tabular-nums ${className}`}>
      <span className="sr-only">{valor}</span>
      <span aria-hidden className="inline-flex">
        {[...valor].map((caracter, i) => {
          if (!/\d/.test(caracter)) return <span key={i}>{caracter}</span>
          const posicion = orden++
          const destino = visto ? 10 + Number(caracter) : 0
          return (
            <span key={i} className="rodillo-columna">
              <span
                className="rodillo-cinta"
                style={{ transform: `translateY(-${destino * 5}%)`, transitionDelay: `${posicion * 90}ms` }}
              >
                {VUELTAS.map((d, j) => (
                  <span key={j}>{d}</span>
                ))}
              </span>
            </span>
          )
        })}
      </span>
    </span>
  )
}

/**
 * LA BOLETA QUE SALE DE LA IMPRESORA, cuando esa parte de la página entra en
 * pantalla: la boca de la térmica arriba y el papel bajando a saltos, como
 * avanza en la de verdad. Es la boleta real de la última venta del minimarket
 * de las fotos (la N° 247, marraqueta y huevos).
 *
 * Antes de verse queda escondida adentro de la impresora, y con movimiento
 * reducido aparece ya impresa (ver `.imprimir` en `index.css`).
 */
export function BoletaQueSeImprime({ ancho = 'w-[15rem] sm:w-[17rem]' }: { ancho?: string }) {
  const { ref, visto } = useALaVista<HTMLDivElement>()
  return (
    <div ref={ref} className={`mx-auto ${ancho}`}>
      {/* La boca de la impresora: más ancha que el papel, y encima de él. */}
      <div
        aria-hidden
        className="relative z-10 -mx-6 h-4 rounded-full bg-navy shadow-[inset_0_2px_5px_rgba(0,0,0,0.6)]"
      />
      {/* El relleno es para que las sombras de las puntas curvadas no se corten. */}
      <div className="-mx-8 -mt-2 overflow-hidden px-8 pb-12">
        <div className={visto ? 'imprimir' : '-translate-y-full'}>
          <Papel>
            <img
              src="/vitrina/ticket.webp"
              alt="Una boleta electrónica impresa: el negocio, su RUT, marraqueta y huevos, el neto, el IVA, el total de $5.680 y Verifique en www.sii.cl"
              width={604}
              height={782}
              loading="lazy"
              className="block h-auto w-full"
            />
          </Papel>
        </div>
      </div>
    </div>
  )
}
