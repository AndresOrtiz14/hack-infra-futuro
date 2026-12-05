import { useId } from 'react'
import {
  alturasDeBarras,
  arcoDeDona,
  areaSuave,
  intensidadesDeRueda,
  lineaSuave,
  lineasDeGrilla,
  porcionesDeRueda,
  puntos,
} from '../lib/graficos'
import type { OpcionDeVista } from '../lib/vistas-de-graficos'

/**
 * LOS GRÁFICOS.
 *
 * Son tres: la línea, las barras y la barra de ranking. Cada gráfico del
 * Resumen abre en la suya (ver `lib/vistas-de-graficos`): las ventas del
 * período en línea, desde el 04-11-2026; lo demás en barras. Desde esa fecha
 * hay además una vista para elegir en cada uno: barras o línea, y la rueda para
 * la parte de cada uno en el total. Lo elegido no se guarda. La línea también
 * va, chica, en la ficha de las ventas de hoy: con sus días y sus montos,
 * porque una raya sola no se entendía.
 *
 * LA REGLA DE COLOR: uno solo, el de la marca, con la opacidad haciendo el
 * trabajo. Un gráfico con seis colores saturados obliga a ir a la leyenda por
 * cada dato, y a la tercera mirada del día cansa. Lo que importa va opaco, el
 * contexto va translúcido, y la grilla es del gris de las líneas.
 *
 * Todo en SVG a mano: son tres formas y una librería de gráficos pesa más que
 * este archivo entero.
 */

export interface BarraDePeriodo {
  label: string
  valor: number
  /** El período en curso: es el único que va a color pleno. */
  esActual?: boolean
  /** `false` para no repetir la etiqueta cuando hay treinta barras. */
  conLabel?: boolean
  /**
   * Un período que todavía no llega (el jueves, si hoy es miércoles): el
   * gráfico muestra su nombre pero no lo dibuja, ni punto ni barra. Un cero
   * diría que no se vendió nada.
   */
  sinDato?: boolean
}

/**
 * Las barras del período.
 *
 * La grilla es la mitad de lo que las hace legibles y no cuesta tinta: sin
 * líneas de referencia hay que estimar a ojo si una barra es el doble de otra.
 */
export function GraficoDeBarras({
  datos,
  alto = 150,
  formato,
}: {
  datos: readonly BarraDePeriodo[]
  alto?: number
  /** Cómo se escribe el valor arriba de la barra. Sin esto, no se escribe. */
  formato?: (valor: number) => string
}) {
  const alturas = alturasDeBarras(datos.map((d) => d.valor))
  const techo = Math.max(...datos.map((d) => d.valor), 0)
  const apretado = datos.length > 12
  // Con más de siete columnas, el monto de cada una no cabe sin pisar al de al lado: van
  // solo el más alto y el actual. Con siete o menos (la semana, el semestre), todos.
  const todosLosMontos = datos.length <= 7

  return (
    <div>
      <div className="relative" style={{ height: alto }}>
        {/* La grilla va detrás de todo y no se puede tocar. */}
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {lineasDeGrilla().map((pct) => (
            <div
              key={pct}
              className="absolute inset-x-0 border-t border-linea"
              style={{ top: `${pct}%` }}
            />
          ))}
        </div>
        <div className={`relative flex h-full items-end ${apretado ? 'gap-[3px]' : 'gap-3'}`}>
          {datos.map((d, i) => (
            <div key={i} className="flex h-full min-w-0 flex-1 flex-col justify-end">
              {formato && (
                // El monto se escribe entero, aunque sea más ancho que su columna: cortado
                // ("$33…") no decía nada. En las orillas se corre hacia adentro.
                <span className="relative mb-1.5 block h-4">
                  {!d.sinDato && d.valor > 0 && (todosLosMontos || d.esActual || d.valor === techo) && (
                    <span
                      className={`absolute bottom-0 whitespace-nowrap font-mono tabular-nums text-xs ${
                        i === 0 ? 'left-0' : i === datos.length - 1 ? 'right-0' : 'left-1/2 -translate-x-1/2'
                      } ${d.esActual ? 'font-medium text-acento' : 'text-grisclaro'}`}
                    >
                      {formato(d.valor)}
                    </span>
                  )}
                </span>
              )}
              {/* Un día que no llega no tiene barra: solo su lugar y su nombre. */}
              {!d.sinDato && (
                <div
                  className={`mx-auto w-full rounded-t transition-[height] duration-300 ${
                    d.esActual ? 'bg-acento' : 'bg-acento/20'
                  } ${apretado ? '' : 'max-w-[42px]'}`}
                  style={{ height: `${alturas[i]}%` }}
                />
              )}
            </div>
          ))}
        </div>
      </div>
      <div className={`mt-2 flex ${apretado ? 'gap-[3px]' : 'gap-3'}`}>
        {datos.map((d, i) => (
          <div key={i} className="min-w-0 flex-1 text-center">
            <span
              className={`truncate text-xs ${
                d.esActual ? 'font-medium text-acento' : d.sinDato ? 'text-grisclaro/50' : 'text-grisclaro'
              }`}
            >
              {d.conLabel === false ? '' : d.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

/**
 * Una fila de ranking: nombre, barra y monto.
 *
 * Reemplaza al anillo de porcentajes. El anillo se ve lindo y se lee mal: para
 * saber si el segundo es la mitad del primero hay que comparar dos arcos. Con
 * barras alineadas, eso se ve sin pensar.
 */
export function BarraDeRanking({
  etiqueta,
  valor,
  proporcion,
  nota,
}: {
  etiqueta: string
  /** Ya formateado: el gráfico no decide cómo se escribe la plata. */
  valor: string
  /** Entre 0 y 1, contra el primero del ranking. */
  proporcion: number
  nota?: string
}) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="truncate">{etiqueta}</span>
        <span className="shrink-0 font-mono tabular-nums">{valor}</span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-bgsoft">
        <div
          className="h-full rounded-full bg-acento/70"
          style={{ width: `${Math.max(2, Math.min(1, proporcion) * 100)}%` }}
        />
      </div>
      {nota && <div className="mt-1 text-xs text-grisclaro">{nota}</div>}
    </div>
  )
}

/**
 * Las ventas del período como línea: la misma serie que las barras, para ver
 * la TENDENCIA cuando son muchos períodos (un semestre, un año). Los puntos
 * caen al centro de donde irían las barras, así las etiquetas de abajo son las
 * mismas y cambiar de vista no mueve nada de lugar.
 */
export function GraficoDeLinea({
  datos,
  alto = 150,
  formato,
  soloLosDestacados = false,
}: {
  datos: readonly BarraDePeriodo[]
  alto?: number
  formato?: (valor: number) => string
  /**
   * Escribe el monto solo del período actual y del más alto. Para un espacio
   * angosto, como la ficha de las ventas de hoy: siete montos en un cuarto de
   * pantalla se pisan.
   */
  soloLosDestacados?: boolean
}) {
  const id = useId()
  const n = datos.length
  // Lo que todavía no llega no entra en la línea ni en la escala: solo deja su columna y su nombre.
  const conDato = datos.flatMap((d, i) => (d.sinDato ? [] : [{ d, i }]))
  const valores = conDato.map(({ d }) => d.valor)
  const ys = puntos(valores, 100)
  const ps = conDato.map(({ d, i }, k) => ({ d, x: ((i + 0.5) / Math.max(1, n)) * 100, y: ys[k].y }))
  const techo = Math.max(...valores, 0)
  const apretado = n > 12 || soloLosDestacados
  // Con los puntos al centro de cada columna, la línea arranca y termina en los bordes del primero y el último,
  // salvo donde siguen días sin dato: ahí la línea termina en el último punto.
  // Con un solo punto no hay línea: estirarlo de borde a borde dibujaría ventas parejas que no hubo.
  const primero = ps[0]
  const ultimo = ps[ps.length - 1]
  const conBordes =
    ps.length > 1
      ? [
          ...(conDato[0].i === 0 ? [{ x: 0, y: primero.y }] : []),
          ...ps,
          ...(conDato[conDato.length - 1].i === n - 1 ? [{ x: 100, y: ultimo.y }] : []),
        ]
      : []

  return (
    <div>
      <div className="relative" style={{ height: alto }}>
        <div aria-hidden className="pointer-events-none absolute inset-0">
          {lineasDeGrilla().map((pct) => (
            <div key={pct} className="absolute inset-x-0 border-t border-linea" style={{ top: `${pct}%` }} />
          ))}
        </div>
        {/* Lo dibujado deja 20 px arriba para escribir el valor sobre el punto más alto. */}
        <div className="absolute inset-x-0 bottom-0 top-5">
          {/* `overflow-visible`: el cero cae en el borde de abajo y sin esto se recortaba la mitad del trazo. */}
          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            aria-hidden
            className="absolute inset-0 size-full overflow-visible text-acento"
          >
            <defs>
              <linearGradient id={id} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="currentColor" stopOpacity="0.18" />
                <stop offset="100%" stopColor="currentColor" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={areaSuave(conBordes, 100)} fill={`url(#${id})`} />
            <path
              d={lineaSuave(conBordes)}
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>
          {/* Los puntos van en HTML: en el SVG estirado saldrían ovalados. */}
          {ps.map((p, i) => {
            const d = p.d
            const conValor = formato && d.valor > 0 && (d.esActual || d.valor === techo || !apretado)
            // En las orillas el monto se corre hacia adentro, para que no se salga de la tarjeta.
            const alineado = p.x > 85 ? 'right-0 translate-x-1' : p.x < 15 ? 'left-0 -translate-x-1' : '-translate-x-1/2'
            return (
              <div key={i} className="absolute" style={{ left: `${p.x}%`, top: `${p.y}%` }}>
                <span
                  className={`absolute block -translate-x-1/2 -translate-y-1/2 rounded-full ${
                    d.esActual ? 'size-2.5 bg-acento ring-2 ring-white' : `bg-acento/40 ${apretado ? 'size-1.5' : 'size-2'}`
                  }`}
                />
                {conValor && (
                  <span
                    className={`absolute bottom-2 ${alineado} whitespace-nowrap font-mono text-xs tabular-nums ${
                      d.esActual ? 'font-medium text-acento' : 'text-grisclaro'
                    }`}
                  >
                    {formato(d.valor)}
                  </span>
                )}
              </div>
            )
          })}
        </div>
      </div>
      <div className={`mt-2 flex ${apretado ? 'gap-[3px]' : 'gap-3'}`}>
        {datos.map((d, i) => (
          <div key={i} className="min-w-0 flex-1 text-center">
            <span
              className={`truncate text-xs ${
                d.esActual ? 'font-medium text-acento' : d.sinDato ? 'text-grisclaro/50' : 'text-grisclaro'
              }`}
            >
              {d.conLabel === false ? '' : d.label}
            </span>
          </div>
        ))}
      </div>
    </div>
  )
}

export interface ParteDeRueda {
  etiqueta: string
  /** Su parte del total, entre 0 y 1. */
  proporcion: number
  /** Ya formateado, para la leyenda: el gráfico no decide cómo se escribe la plata. */
  valor: string
  /** Un dato chico al lado del valor, en gris: el porcentaje cuando el valor es plata. */
  nota?: string
  /** El resto ("Otros"): va en gris, para que el azul quede para lo que tiene nombre. */
  esResto?: boolean
}

/**
 * La rueda: la parte de cada uno en el total, con su leyenda al lado y, si se
 * pide, el total al centro. El azul va de pleno a claro en el mismo orden de la
 * leyenda, y el resto en gris.
 */
export function GraficoDeRueda({ partes, centro }: { partes: readonly ParteDeRueda[]; centro?: { valor: string; etiqueta: string } }) {
  const porciones = porcionesDeRueda(partes.map((p) => p.proporcion))
  const intensidades = intensidadesDeRueda(partes.filter((p) => !p.esResto).length)
  let siguiente = 0
  const tonos = partes.map((p) => (p.esResto ? null : intensidades[siguiente++]))
  const leer = partes.map((p) => `${p.etiqueta}: ${Math.round(p.proporcion * 100)}%`).join(', ')

  return (
    <div className="flex flex-col items-center gap-5 sm:flex-row">
      <div className="relative size-40 shrink-0">
        <svg viewBox="0 0 100 100" role="img" aria-label={leer} className="size-full">
          {porciones.map((porcion, i) => (
            <path
              key={i}
              d={arcoDeDona(porcion)}
              className={tonos[i] === null ? 'fill-grisclaro stroke-white' : 'fill-acento stroke-white'}
              fillOpacity={tonos[i] ?? 0.35}
              strokeWidth={1.2}
            />
          ))}
        </svg>
        {centro && (
          <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
            <span className="font-mono text-base font-semibold tabular-nums">{centro.valor}</span>
            <span className="text-xs text-grisclaro">{centro.etiqueta}</span>
          </div>
        )}
      </div>
      <ul className="w-full min-w-0 space-y-2">
        {partes.map((p, i) => (
          <li key={i} className="flex items-center gap-2.5 text-sm">
            <span
              aria-hidden
              className={`size-2.5 shrink-0 rounded-full ${tonos[i] === null ? 'bg-grisclaro' : 'bg-acento'}`}
              style={{ opacity: tonos[i] ?? 0.35 }}
            />
            <span className="min-w-0 flex-1 truncate">{p.etiqueta}</span>
            <span className="shrink-0 font-mono tabular-nums">{p.valor}</span>
            {p.nota && <span className="w-9 shrink-0 text-right font-mono text-xs tabular-nums text-grisclaro">{p.nota}</span>}
          </li>
        ))}
      </ul>
    </div>
  )
}

/**
 * Para elegir cómo se ve un gráfico: igual al selector de Semana, Mes, Semestre
 * y Año, para que se lea como lo que es, una forma de mirar lo mismo.
 */
export function SelectorDeVista<T extends string>({
  opciones,
  valor,
  onCambio,
  etiqueta,
}: {
  opciones: readonly OpcionDeVista<T>[]
  valor: T
  onCambio: (vista: T) => void
  /** Para el lector de pantalla: "Ver las ventas como". */
  etiqueta: string
}) {
  return (
    <div role="group" aria-label={etiqueta} className="flex rounded-lg bg-bgsoft p-0.5">
      {opciones.map((o) => (
        <button
          key={o.id}
          type="button"
          aria-pressed={valor === o.id}
          onClick={() => onCambio(o.id)}
          className={`rounded-lg px-2.5 py-1 text-xs transition ${
            valor === o.id ? 'bg-white font-semibold text-tinta shadow-sm ring-1 ring-linea' : 'text-gris'
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  )
}
