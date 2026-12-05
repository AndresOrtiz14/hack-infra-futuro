import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent, type MouseEvent, type PointerEvent, type ReactNode } from 'react'
import { bloqueEntre, estaEnElBloque, leerPegado, type Celda, type Leido } from '../lib/celdas'
import type { Cambio } from '../lib/borrador'
import { clp } from '../lib/format'
import { cantidadParaEscribir } from '../lib/numero-escrito'
import type { Orden } from '../lib/orden-y-filtros'
import { toast } from '../lib/toast'
import { MenuDeColumna, filtroPuesto, type FiltroDeColumna } from './MenuDeColumna'
import { Paginas } from './Paginas'

export interface ColumnaDeTabla<F> {
  id: string
  titulo: string
  /** Debajo del título: "sin IVA", "lo que contaste". */
  detalle?: string
  /** Lo menos que mide, en rem. */
  ancho: number
  /** El número de la celda: se alinea a la derecha, se suma al elegir varias y es lo que se copia. */
  numero?: (f: F) => number | null
  formato?: 'pesos' | 'cantidad' | 'porcentaje'
  /** Lo que se copia de una celda sin número. */
  texto?: (f: F) => string
  ver: (f: F) => ReactNode
  /** Lo escrito en la celda. Sin esto, no se escribe. */
  leer?: (texto: string, f: F) => Leido
  /** Lo que queda escrito al abrir la celda para corregirla. */
  alEditar?: (f: F) => string
  /** El `datalist` con lo que se sugiere al escribir. */
  sugerencias?: string
  /** En vez de escribir, abre una ventana: la ficha desde el nombre, o sumar lo que llega en cajas. */
  abrir?: (f: F) => (() => void) | null
  /** Se ordena por esta columna. */
  ordena?: boolean
  filtro?: FiltroDeColumna
  /** El total de todo lo que calza, al pie. */
  total?: ReactNode
}

const CEBRA = 'group-odd/fila:bg-[color-mix(in_oklab,var(--color-acento)_5%,var(--color-white))]'
const ELEGIDA = 'bg-[color-mix(in_oklab,var(--color-acento)_16%,var(--color-white))]'
const FORMATOS = { pesos: clp, cantidad: (n: number) => n.toLocaleString('es-CL'), porcentaje: (n: number) => `${Math.round(n)}%` }

/**
 * LA TABLA DE PRODUCTOS, STOCK Y CAMBIAR PRECIOS, COMO LAS DE EXCEL
 * (03-12-2026, la idea 2 de las que se mostraron).
 *
 * Cada columna tiene su botón para ordenar y filtrar, se escribe en la misma
 * celda, y sirve lo que la gente ya sabe: las flechas, Tab, Enter, copiar y
 * pegar desde una planilla, y arrastrar la esquina para repetir hacia abajo.
 * Muestra las filas que caben y las demás van en la pantalla siguiente, con los
 * botones de abajo.
 *
 * Lo escrito no se guarda solo: la pantalla lo lleva en su borrador
 * (`lib/borrador`) y lo guarda todo junto.
 */
export function TablaExcel<F>({
  nombre,
  columnas,
  filas,
  idDe,
  cambiada,
  onCambios,
  onDeshacer,
  orden,
  onOrden,
  cuenta,
  pagina,
  paginas,
  onIr,
  tenue = false,
}: {
  /** Qué tabla es, para el lector de pantalla. */
  nombre: string
  columnas: ReadonlyArray<ColumnaDeTabla<F>>
  filas: readonly F[]
  idDe: (f: F) => string
  /** ¿Tiene un cambio sin guardar? */
  cambiada: (f: F, columna: string) => boolean
  onCambios: (cambios: Array<Cambio<F>>) => void
  onDeshacer: (() => void) | null
  orden: Orden | null
  onOrden: (orden: Orden | null) => void
  /** "1 a 12 de 2.152 productos". */
  cuenta: string
  pagina: number
  paginas: number
  onIr: (pagina: number) => void
  /** Llega la página siguiente: la de antes se ve más suave. */
  tenue?: boolean
}) {
  const rejilla = useRef<HTMLDivElement>(null)
  const primeraQueSeEscribe = Math.max(0, columnas.findIndex((c) => c.leer))
  const [activa, setActiva] = useState<Celda>({ fila: 0, columna: primeraQueSeEscribe })
  const [esquina, setEsquina] = useState<Celda>(activa)
  /** La celda que se está escribiendo; `empieza` es la primera tecla, que reemplaza lo que había. */
  const [editando, setEditando] = useState<{ empieza: string | null } | null>(null)
  /** Hasta qué fila se está arrastrando la esquina. */
  const [rellenaHasta, setRellenaHasta] = useState<number | null>(null)
  const [menu, setMenu] = useState<{ columna: string; boton: HTMLElement } | null>(null)
  const conDedo = useRef(false)

  // Otra página u otro orden son otras filas: se parte de la primera.
  const huella = filas.map(idDe).join('|')
  const [huellaVista, setHuellaVista] = useState(huella)
  if (huella !== huellaVista) {
    setHuellaVista(huella)
    const inicio = { fila: 0, columna: activa.columna }
    setActiva(inicio)
    setEsquina(inicio)
    setEditando(null)
  }

  const bloque = bloqueEntre(activa, esquina)
  const columnaActiva = columnas[activa.columna]
  const filaActiva = filas[activa.fila]
  const tope = (c: Celda): Celda => ({
    fila: Math.max(0, Math.min(c.fila, filas.length - 1)),
    columna: Math.max(0, Math.min(c.columna, columnas.length - 1)),
  })
  const ir = (a: Celda, extender = false) => {
    const celda = tope(a)
    if (!extender) setActiva(celda)
    setEsquina(celda)
    document.getElementById(idDeLaCelda(celda.fila, celda.columna))?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const idDeLaCelda = (fila: number, columna: number) => `celda-${columnas[columna]?.id}-${fila}`
  const enfocar = () => rejilla.current?.focus({ preventScroll: true })

  const valorCopiado = (f: F, c: ColumnaDeTabla<F>) => (c.numero ? cantidadParaEscribir(c.numero(f) ?? '') : (c.texto?.(f) ?? ''))

  /** Escribe en varias celdas de una vez (pegar, borrar, arrastrar). Lo que no se entiende se dice y no se toca. */
  function escribir(celdas: Array<Celda & { texto: string }>) {
    const cambios: Array<Cambio<F>> = []
    let aviso: string | null = null
    for (const { fila, columna, texto } of celdas) {
      const f = filas[fila]
      const c = columnas[columna]
      if (f === undefined || c?.leer === undefined) continue
      if (c.abrir?.(f)) {
        if (texto.trim() !== '') aviso ??= `${c.titulo}: ese producto llega en cajas o lleva fecha. Toca su celda para anotarlo.`
        continue
      }
      const leido: Leido = texto.trim() === '' ? { valor: null } : c.leer(texto, f)
      if ('aviso' in leido) aviso ??= leido.aviso
      else cambios.push({ id: idDe(f), fila: f, campo: c.id, valor: leido.valor })
    }
    if (cambios.length > 0) onCambios(cambios)
    if (aviso !== null) toast(aviso, 'error')
  }
  const celdasDelBloque = (texto: string) => {
    const celdas: Array<Celda & { texto: string }> = []
    for (let fila = bloque.desde.fila; fila <= bloque.hasta.fila; fila++)
      for (let columna = bloque.desde.columna; columna <= bloque.hasta.columna; columna++) celdas.push({ fila, columna, texto })
    return celdas
  }

  /** Enter, doble clic o una tecla: escribe, o abre la ventana de esa celda. */
  function entrar(celda: Celda, empieza: string | null) {
    const c = columnas[celda.columna]
    const f = filas[celda.fila]
    if (f === undefined || c === undefined) return
    const ventana = c.abrir?.(f)
    if (ventana) ventana()
    else if (c.leer) setEditando({ empieza })
  }
  function terminar(texto: string | null, paso?: Celda) {
    setEditando(null)
    if (texto !== null) escribir([{ ...activa, texto }])
    if (paso === undefined) return
    enfocar()
    ir({ fila: activa.fila + paso.fila, columna: activa.columna + paso.columna })
  }

  function alTeclear(e: KeyboardEvent<HTMLDivElement>) {
    if (e.target !== rejilla.current) return
    const conControl = e.ctrlKey || e.metaKey
    const pasos: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
    const paso = pasos[e.key]
    if (paso) {
      const desde = e.shiftKey ? esquina : activa
      const cuanto = conControl ? 99 : 1
      ir({ fila: desde.fila + paso[0] * cuanto, columna: desde.columna + paso[1] * cuanto }, e.shiftKey)
    } else if (e.key === 'PageDown' && pagina < paginas) onIr(pagina + 1)
    else if (e.key === 'PageUp' && pagina > 1) onIr(pagina - 1)
    else if (e.key === 'Tab') {
      const columna = activa.columna + (e.shiftKey ? -1 : 1)
      // En la punta, Tab sale de la tabla como siempre.
      if (columna < 0 || columna >= columnas.length) return
      ir({ ...activa, columna })
    } else if (e.key === 'Enter' && !columnaActiva?.leer) entrar(activa, null)
    else if (e.key === 'Enter') ir({ ...activa, fila: activa.fila + (e.shiftKey ? -1 : 1) })
    else if (e.key === 'F2') entrar(activa, null)
    else if (e.key === 'Delete' || e.key === 'Backspace') escribir(celdasDelBloque(''))
    else if (conControl && e.key.toLowerCase() === 'z') onDeshacer?.()
    else if (e.key.length === 1 && e.key !== ' ' && !conControl && !e.altKey) entrar(activa, e.key)
    else return
    e.preventDefault()
  }

  const celdaDe = (e: { target: EventTarget }): Celda | null => {
    const td = (e.target as Element).closest?.<HTMLElement>('td[data-fila]')
    return td ? { fila: Number(td.dataset.fila), columna: Number(td.dataset.columna) } : null
  }
  function alApretar(e: PointerEvent<HTMLElement>) {
    conDedo.current = e.pointerType !== 'mouse'
    const celda = celdaDe(e)
    if (celda === null || conDedo.current || e.button !== 0 || (e.target as Element).closest('button, input')) return
    // Sin esto el navegador marca el texto de las celdas al arrastrar.
    e.preventDefault()
    enfocar()
    if ((e.target as Element).closest('[data-tirador]')) {
      setRellenaHasta(bloque.hasta.fila)
      return
    }
    const yaEstaba = celda.fila === activa.fila && celda.columna === activa.columna
    ir(celda, e.shiftKey)
    // El segundo clic abre la celda: no hay que saber lo del doble clic.
    if (yaEstaba && !e.shiftKey && columnas[celda.columna]?.leer) entrar(celda, null)
  }
  function alArrastrar(e: PointerEvent<HTMLElement>) {
    const celda = celdaDe(e)
    if (celda === null || e.buttons !== 1 || conDedo.current || editando) return
    if (rellenaHasta === null) setEsquina(celda)
    else setRellenaHasta(Math.max(bloque.hasta.fila, celda.fila))
  }
  function alSoltar() {
    if (rellenaHasta === null) return
    const { desde, hasta } = bloque
    const alto = hasta.fila - desde.fila + 1
    const celdas: Array<Celda & { texto: string }> = []
    for (let fila = hasta.fila + 1; fila <= rellenaHasta; fila++)
      for (let columna = desde.columna; columna <= hasta.columna; columna++) {
        const origen = filas[desde.fila + ((fila - desde.fila) % alto)]
        const c = columnas[columna]
        celdas.push({ fila, columna, texto: c.alEditar?.(origen) ?? valorCopiado(origen, c) })
      }
    setRellenaHasta(null)
    if (celdas.length === 0) return
    escribir(celdas)
    setEsquina({ fila: rellenaHasta, columna: hasta.columna })
  }
  /** Con el dedo, un toque escribe: no hay teclado con qué moverse. */
  function alTocar(e: MouseEvent<HTMLElement>) {
    const celda = celdaDe(e)
    if (!conDedo.current || celda === null || (e.target as Element).closest('button, input')) return
    ir(celda)
    entrar(celda, null)
  }

  // Copiar y pegar llegan al documento, no a la tabla: se atienden si el foco está en ella.
  useEffect(() => {
    const copiar = (e: ClipboardEvent) => {
      if (document.activeElement !== rejilla.current || e.clipboardData === null) return
      const texto = filas
        .slice(bloque.desde.fila, bloque.hasta.fila + 1)
        .map((f) => columnas.slice(bloque.desde.columna, bloque.hasta.columna + 1).map((c) => valorCopiado(f, c)).join('\t'))
        .join('\n')
      e.clipboardData.setData('text/plain', texto)
      e.preventDefault()
    }
    const pegar = (e: ClipboardEvent) => {
      if (document.activeElement !== rejilla.current || e.clipboardData === null) return
      e.preventDefault()
      const datos = leerPegado(e.clipboardData.getData('text/plain'))
      const { fila, columna } = bloque.desde
      if (datos.length === 1 && datos[0].length === 1) escribir(celdasDelBloque(datos[0][0]))
      else escribir(datos.flatMap((linea, i) => linea.map((texto, j) => ({ fila: fila + i, columna: columna + j, texto }))))
    }
    document.addEventListener('copy', copiar)
    document.addEventListener('paste', pegar)
    return () => {
      document.removeEventListener('copy', copiar)
      document.removeEventListener('paste', pegar)
    }
  })

  const conTotal = columnas.some((c) => c.total !== undefined)
  const fija = (i: number) => (i === 0 ? 'sticky left-0 z-10' : '')
  return (
    <div className={`transition-opacity ${tenue ? 'opacity-60' : ''}`} aria-busy={tenue}>
      <div
        ref={rejilla}
        role="grid"
        aria-label={nombre}
        aria-activedescendant={filaActiva !== undefined ? idDeLaCelda(activa.fila, activa.columna) : undefined}
        tabIndex={0}
        onKeyDown={alTeclear}
        className="group/tabla overflow-x-auto rounded-t-xl shadow-none! outline-none!"
      >
        <table className="w-full border-separate border-spacing-0 text-sm select-none">
          <thead>
            <tr className="text-left">
              {columnas.map((c, i) => {
                const deEsta = orden?.columna === c.id ? orden.sentido : null
                const puesto = deEsta !== null || filtroPuesto(c.filtro)
                return (
                  <th
                    key={c.id}
                    scope="col"
                    style={{ '--ancho': `${c.ancho}rem` } as CSSProperties}
                    aria-sort={deEsta === null ? undefined : deEsta === 'sube' ? 'ascending' : 'descending'}
                    className={`h-10 min-w-(--ancho) border-b border-linea bg-white px-2.5 py-1 font-semibold ${fija(i)} ${i === 0 ? 'max-sm:min-w-40' : ''}`}
                  >
                    <div className={`flex items-center gap-1.5 ${c.numero ? 'justify-end text-right' : ''}`}>
                      <span className="leading-tight">
                        {c.titulo}
                        {c.detalle && <span className="block text-xs font-normal text-gris">{c.detalle}</span>}
                      </span>
                      {(c.ordena || c.filtro) && (
                        <button
                          type="button"
                          aria-label={`Ordenar o filtrar ${c.titulo}`}
                          aria-haspopup="dialog"
                          aria-expanded={menu?.columna === c.id}
                          onClick={(e) =>
                            setMenu(menu?.columna === c.id ? null : { columna: c.id, boton: e.currentTarget })
                          }
                          className={`chico grid size-7 shrink-0 place-items-center rounded-md pointer-coarse:size-11 ${
                            puesto ? 'bg-acento/10 text-acento' : 'text-grisclaro hover:bg-bgsoft hover:text-tinta'
                          }`}
                        >
                          <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                            <path
                              d={
                                filtroPuesto(c.filtro)
                                  ? 'M1 1h10L7.4 5.8V11L4.6 9.4V5.8z'
                                  : deEsta === 'sube'
                                    ? 'M6 2l4.5 7h-9z'
                                    : deEsta === 'baja'
                                      ? 'M6 10L1.5 3h9z'
                                      : 'M2 4h8L6 9z'
                              }
                            />
                          </svg>
                        </button>
                      )}
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody onPointerDown={alApretar} onPointerOver={alArrastrar} onPointerUp={alSoltar} onClick={alTocar}>
            {filas.map((f, i) => (
              <tr key={idDe(f)} className="group/fila">
                {columnas.map((c, j) => {
                  const esActiva = i === activa.fila && j === activa.columna
                  const seRellena =
                    rellenaHasta !== null && i > bloque.hasta.fila && i <= rellenaHasta && j >= bloque.desde.columna && j <= bloque.hasta.columna
                  const elegida = (!esActiva && estaEnElBloque(bloque, i, j)) || seRellena
                  const escribiendo = esActiva && editando !== null
                  const conTirador = c.leer && !editando && rellenaHasta === null && i === bloque.hasta.fila && j === bloque.hasta.columna
                  return (
                    <td
                      key={c.id}
                      id={idDeLaCelda(i, j)}
                      data-fila={i}
                      data-columna={j}
                      role="gridcell"
                      aria-selected={esActiva || elegida}
                      aria-readonly={!c.leer}
                      className={`h-9 whitespace-nowrap pointer-coarse:h-11 ${j === 0 ? 'sticky left-0 z-10' : 'relative'} ${
                        c.numero ? 'text-right font-mono tabular-nums' : ''
                      } ${c.leer ? 'cursor-cell' : ''} ${escribiendo ? '' : 'px-2.5'} ${
                        elegida ? ELEGIDA : `bg-white ${CEBRA}`
                      } ${esActiva ? 'group-focus-within/tabla:outline-2 group-focus-within/tabla:-outline-offset-2 outline-acento' : ''}`}
                    >
                      {escribiendo ? (
                        <Escribiendo
                          etiqueta={c.titulo}
                          columna={c}
                          empieza={editando.empieza}
                          actual={c.alEditar?.(f) ?? valorCopiado(f, c)}
                          alTerminar={terminar}
                        />
                      ) : (
                        c.ver(f)
                      )}
                      {cambiada(f, c.id) && !escribiendo && (
                        <>
                          <span aria-hidden="true" className="absolute right-0 top-0 border-4 border-acento border-b-transparent border-l-transparent" />
                          <span className="sr-only">, sin guardar</span>
                        </>
                      )}
                      {conTirador && (
                        <span
                          data-tirador
                          title="Arrastra para repetir hacia abajo"
                          className="absolute bottom-0 right-0 z-10 hidden size-2.5 cursor-crosshair border border-white bg-acento group-focus-within/tabla:pointer-fine:block"
                        />
                      )}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
          {conTotal && (
            <tfoot>
              <tr>
                {columnas.map((c, j) => (
                  <td
                    key={c.id}
                    className={`h-9 whitespace-nowrap border-t border-linea bg-white px-2.5 font-semibold ${fija(j)} ${
                      c.numero ? 'text-right font-mono tabular-nums' : ''
                    }`}
                  >
                    {c.total}
                  </td>
                ))}
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* EL PIE SE QUEDA ABAJO: los botones para pasar a la pantalla siguiente
          están siempre en el mismo lugar, aunque la ventana sea baja. */}
      <div className="sticky -bottom-4 z-20 grid items-center gap-x-4 gap-y-2 rounded-b-xl border-t border-linea bg-white px-3 py-2 text-sm text-gris lg:-bottom-8 lg:grid-cols-[1fr_auto_1fr]">
        <p aria-live="polite">{cuenta}</p>
        <div>
          <Paginas pagina={pagina} paginas={paginas} onIr={onIr} className="" />
        </div>
        <p className="hidden text-right xl:block">
          {resumenDelBloque(filas, columnas, bloque) ??
            // El porcentaje es de los precios: en una cantidad no se entiende.
            (columnas.some((c) => c.leer && c.numero && c.formato === undefined)
              ? 'Puedes escribir +10% o =12*6'
              : columnas.some((c) => c.leer) && 'Puedes escribir =12*6')}
        </p>
      </div>

      {menu !== null &&
        columnas
          .filter((c) => c.id === menu.columna)
          .map((c) => (
            <MenuDeColumna
              key={c.id}
              titulo={c.titulo}
              numerica={c.numero !== undefined}
              boton={menu.boton}
              orden={orden?.columna === c.id ? orden.sentido : null}
              alOrdenar={c.ordena ? (sentido) => onOrden(sentido === null ? null : { columna: c.id, sentido }) : undefined}
              filtro={c.filtro}
              onClose={() => setMenu(null)}
            />
          ))}
    </div>
  )
}

/** EL HUECO DONDE SE ESCRIBE: en una celda vacía no se nota que se puede. */
export function Hueco({ children }: { children?: ReactNode }) {
  return (
    <span className="-mr-1 inline-block min-w-20 rounded border border-linea bg-white px-1 leading-6 text-grisclaro">{children ?? ' '}</span>
  )
}

/** "Suma $12.900 · Promedio $3.225", con varios números elegidos en una columna. */
function resumenDelBloque<F>(
  filas: readonly F[],
  columnas: ReadonlyArray<ColumnaDeTabla<F>>,
  { desde, hasta }: ReturnType<typeof bloqueEntre>,
): string | null {
  const c = columnas[desde.columna]
  if (desde.columna !== hasta.columna || !c?.numero) return null
  const numeros = filas.slice(desde.fila, hasta.fila + 1).flatMap((f) => c.numero?.(f) ?? [])
  if (numeros.length < 2) return null
  const formato = FORMATOS[c.formato ?? 'pesos']
  const suma = numeros.reduce((a, b) => a + b, 0)
  const promedio = `Promedio ${formato(Math.round((suma / numeros.length) * 10) / 10)}`
  return c.formato === 'porcentaje' ? promedio : `Suma ${formato(suma)} · ${promedio}`
}

/** El campo dentro de la celda. Enter y Tab guardan y avanzan, Escape la deja como estaba. */
function Escribiendo<F>({
  etiqueta,
  columna,
  empieza,
  actual,
  alTerminar,
}: {
  etiqueta: string
  columna: ColumnaDeTabla<F>
  empieza: string | null
  actual: string
  alTerminar: (texto: string | null, paso?: Celda) => void
}) {
  const listo = useRef(false)
  const escribio = useRef(empieza !== null)
  const cerrar = (texto: string, guarda: boolean, paso?: Celda) => {
    if (listo.current) return
    listo.current = true
    // Entrar y salir sin escribir no es un cambio. Se mira si escribió y no si el texto
    // es otro: con un faltante la celda dice 0, y contar 0 es justo lo que hay que guardar.
    alTerminar(guarda && escribio.current ? texto : null, paso)
  }
  return (
    <input
      autoFocus
      aria-label={etiqueta}
      defaultValue={empieza ?? actual}
      list={columna.sugerencias}
      inputMode={columna.numero ? 'decimal' : undefined}
      onFocus={(e) => empieza === null && e.target.select()}
      onInput={() => {
        escribio.current = true
      }}
      onBlur={(e) => cerrar(e.target.value, true)}
      onKeyDown={(e) => {
        const texto = e.currentTarget.value
        const flecha = empieza !== null && !columna.sugerencias && { ArrowUp: -1, ArrowDown: 1 }[e.key]
        if (e.key === 'Enter') cerrar(texto, true, { fila: e.shiftKey ? -1 : 1, columna: 0 })
        else if (e.key === 'Tab') cerrar(texto, true, { fila: 0, columna: e.shiftKey ? -1 : 1 })
        else if (e.key === 'Escape') cerrar(texto, false, { fila: 0, columna: 0 })
        else if (flecha) cerrar(texto, true, { fila: flecha, columna: 0 })
        else return
        e.preventDefault()
        e.stopPropagation()
      }}
      // El campo mide lo que la celda: los 44 px de los demás no caben en la fila.
      style={{ minHeight: 0 }}
      className={`absolute inset-0 w-full select-text bg-white px-2.5 shadow-none! outline-2! -outline-offset-2! outline-acento! ${
        columna.numero ? 'text-right font-mono tabular-nums' : ''
      }`}
    />
  )
}
