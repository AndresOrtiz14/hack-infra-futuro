import { paraComparar } from './buscar'
import { contadosValidos, type BorradorDelConteo, type Contado, type Guardado } from './conteo-de-inventario'
import { sePesaOMide } from './unidades'
import { cantidad, clp } from './format'
import type { Presentacion } from '../api/productos'

/**
 * CONTAR DE A UN ESTANTE (25-10-2026, la opción E que eligió Danilo).
 *
 * Antes la toma era UNA lista plana de los 2.150 productos del local: el que
 * contaba la bebida tenía que buscarla entre los confites, y no sabía cuánto
 * le faltaba ni de qué. Ahora el local se cuenta por estante (la categoría del
 * producto), cada estante dice cuánto lleva, y se termina y se ajusta de a uno:
 * lo que no se contó queda como está.
 *
 * Todo lo que decide la pantalla vive acá, sin React, para poder probarlo.
 */

/** Lo que no tiene categoría va junto, al final. */
export const SIN_CATEGORIA = 'Sin categoría'

/** El backend no acepta un conteo de hace más de siete días (`DIAS_MAXIMOS_DEL_CONTEO`). */
export const DIAS_QUE_VALE_UN_CONTEO = 7

/** Lo mínimo de una fila para estas cuentas: el producto y lo que dice el sistema. */
export interface FilaParaContar {
  producto: {
    id: string
    nombre: string
    categoria?: string | null
    unidad: string
    presentaciones?: Presentacion[] | null
  }
  sistema: number
}

/** La clave con que se juntan los estantes: "Cervezas" y "cervezas " son el mismo. */
export function claveDelEstante(categoria: string | null | undefined): string {
  const limpia = (categoria ?? '').trim()
  return limpia === '' ? '' : paraComparar(limpia)
}

export interface Estante {
  /** `''` es "Sin categoría". */
  clave: string
  nombre: string
  /** Cuántos productos hay que contar (sin los escondidos). */
  total: number
  /** Cuántos ya tienen número, escrito o guardado en esta toma. */
  contados: number
  /** Cuántos están escritos y todavía no se mandaron. */
  porGuardar: number
  /** Todo contado y todo guardado: el "Listo" verde. */
  listo: boolean
}

/** Si el producto ya tiene número en esta toma: escrito ahora o guardado antes. */
export function estaContado(id: string, borrador: Pick<BorradorDelConteo, 'contados' | 'guardados'>): boolean {
  return tieneNumero(borrador.contados[id]) || borrador.guardados?.[id] !== undefined
}

function tieneNumero(c: Contado | undefined): c is Contado {
  if (c === undefined || c.valor.trim() === '') return false
  const n = Number(c.valor)
  return Number.isFinite(n) && n >= 0
}

/**
 * LOS ESTANTES DEL LOCAL, con su avance. El nombre que se muestra es el más
 * repetido de los que se juntaron (si diez dicen "Cervezas" y uno "cervezas",
 * se lee "Cervezas"). En orden alfabético, y "Sin categoría" al final: es el
 * cajón de lo que nadie ordenó, no un estante más.
 */
export function estantesDelLocal(
  filas: readonly FilaParaContar[],
  borrador: Pick<BorradorDelConteo, 'contados' | 'guardados'>,
): Estante[] {
  const porClave = new Map<string, { nombres: Map<string, number>; total: number; contados: number; porGuardar: number }>()
  for (const f of filas) {
    const clave = claveDelEstante(f.producto.categoria)
    const nombre = clave === '' ? SIN_CATEGORIA : (f.producto.categoria ?? '').trim()
    const e = porClave.get(clave) ?? { nombres: new Map(), total: 0, contados: 0, porGuardar: 0 }
    e.nombres.set(nombre, (e.nombres.get(nombre) ?? 0) + 1)
    e.total += 1
    if (estaContado(f.producto.id, borrador)) e.contados += 1
    if (tieneNumero(borrador.contados[f.producto.id])) e.porGuardar += 1
    porClave.set(clave, e)
  }
  return [...porClave]
    .map(([clave, e]) => ({
      clave,
      nombre: [...e.nombres].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      total: e.total,
      contados: e.contados,
      porGuardar: e.porGuardar,
      listo: e.total > 0 && e.contados === e.total && e.porGuardar === 0,
    }))
    .sort((a, b) => (a.clave === '' ? 1 : b.clave === '' ? -1 : a.nombre.localeCompare(b.nombre, 'es')))
}

/**
 * EL AVANCE DE ARRIBA: "186 de 2.150 contados · 9%". El porcentaje se redondea,
 * pero nunca dice 100% si falta uno ni 0% si ya se contó algo: "100%" con
 * productos sin contar es mentirle al que está terminando.
 */
export function avanceDelConteo(estantes: readonly Pick<Estante, 'total' | 'contados'>[]): {
  contados: number
  total: number
  porcentaje: number
} {
  const total = estantes.reduce((s, e) => s + e.total, 0)
  const contados = estantes.reduce((s, e) => s + e.contados, 0)
  if (total === 0) return { contados, total, porcentaje: 0 }
  const bruto = Math.round((contados / total) * 100)
  const porcentaje = contados === total ? 100 : contados === 0 ? 0 : Math.min(99, Math.max(1, bruto))
  return { contados, total, porcentaje }
}

/**
 * ESCONDER LO QUE NO VALE LA PENA CONTAR: lo que el sistema dice 0 y no se
 * vendió en los últimos tres meses. Es lo que se descontinuó y nadie sacó del
 * catálogo; contarlo es recorrer el local buscando lo que no está.
 *
 * `vendidos` son los productos que sí se vendieron en esos tres meses, o `null`
 * si la pantalla no lo sabe (el negocio no tiene Reportes, o no se pudo leer):
 * entonces se esconde todo lo que el sistema dice 0, y la casilla lo dice así.
 * Lo que ya se contó nunca se esconde: está a la vista para corregirlo.
 */
export function seEsconde(
  fila: FilaParaContar,
  vendidos: ReadonlySet<string> | null,
  borrador: Pick<BorradorDelConteo, 'contados' | 'guardados'>,
): boolean {
  if (fila.sistema !== 0) return false
  if (estaContado(fila.producto.id, borrador)) return false
  return vendidos === null ? true : !vendidos.has(fila.producto.id)
}

/** La fila escrita hace más de siete días ya no la acepta el servidor: hay que volver a contarla. */
export function contadoVencido(momento: string, ahora: Date): boolean {
  const t = Date.parse(momento)
  if (Number.isNaN(t)) return true
  // Una hora de margen: el pedido tarda, y el reloj del aparato no es el del servidor.
  return ahora.getTime() - t > DIAS_QUE_VALE_UN_CONTEO * 24 * 60 * 60 * 1000 - 60 * 60 * 1000
}

export type EstadoDeLaFila =
  | { tipo: 'sin-contar' }
  | { tipo: 'calza' }
  | { tipo: 'faltan'; cuanto: number }
  | { tipo: 'sobran'; cuanto: number }
  /** Ya se ajustó en esta toma: el sistema quedó en lo contado. */
  | { tipo: 'guardado' }
  /** Escrito hace más de siete días: no se manda, se vuelve a contar. */
  | { tipo: 'vencido' }

/** "Calza", "Faltan 3", "Sobran 2", "Sin contar": lo que dice la fila a la derecha. */
export function estadoDeLaFila(
  id: string,
  sistema: number,
  borrador: Pick<BorradorDelConteo, 'contados' | 'guardados'>,
  ahora: Date,
): EstadoDeLaFila {
  const c = borrador.contados[id]
  if (tieneNumero(c)) {
    if (contadoVencido(c.momento, ahora)) return { tipo: 'vencido' }
    const dif = Math.round((Number(c.valor) - sistema) * 1000) / 1000
    if (dif === 0) return { tipo: 'calza' }
    return dif < 0 ? { tipo: 'faltan', cuanto: -dif } : { tipo: 'sobran', cuanto: dif }
  }
  return borrador.guardados?.[id] !== undefined ? { tipo: 'guardado' } : { tipo: 'sin-contar' }
}

export type Pestana = 'faltan' | 'contados' | 'no-calzan'

function pestanasDeLaFila(estado: EstadoDeLaFila): Pestana[] {
  if (estado.tipo === 'sin-contar') return ['faltan']
  if (estado.tipo === 'faltan' || estado.tipo === 'sobran') return ['contados', 'no-calzan']
  return ['contados']
}

/** Cuántos hay en cada pestaña del estante: "Faltan 43 · Contados 42 · No calzan 6". */
export function cuentasDeLasPestanas(
  filas: readonly FilaParaContar[],
  borrador: Pick<BorradorDelConteo, 'contados' | 'guardados'>,
  ahora: Date,
): Record<Pestana, number> {
  const cuentas: Record<Pestana, number> = { faltan: 0, contados: 0, 'no-calzan': 0 }
  for (const f of filas) {
    for (const p of pestanasDeLaFila(estadoDeLaFila(f.producto.id, f.sistema, borrador, ahora))) cuentas[p] += 1
  }
  return cuentas
}

/**
 * LAS FILAS DE LA PESTAÑA, SIN QUE SE ESCAPEN DE LAS MANOS.
 *
 * En "Faltan", la fila que se empieza a contar deja de faltar: si se fuera de
 * la lista en el primer toque, el "+" siguiente caería en otro producto. Las
 * que se tocaron desde que se eligió esta pestaña (`siguen`) se quedan a la
 * vista hasta cambiar de pestaña o de estante.
 */
export function filasDeLaPestana<F extends FilaParaContar>(
  filas: readonly F[],
  pestana: Pestana,
  borrador: Pick<BorradorDelConteo, 'contados' | 'guardados'>,
  ahora: Date,
  siguen: ReadonlySet<string> = new Set(),
): F[] {
  return filas.filter(
    (f) =>
      siguen.has(f.producto.id) ||
      pestanasDeLaFila(estadoDeLaFila(f.producto.id, f.sistema, borrador, ahora)).includes(pestana),
  )
}

/**
 * EL NÚMERO NUEVO DESPUÉS DE UN "+", UN "−" O UNA PASADA DEL ESCÁNER. Lo que
 * no se entiende vale 0 (se empieza a contar de nuevo), nunca baja de 0, y se
 * redondea a tres decimales para que 0,1 + 0,2 no quede en 0,30000000000000004.
 */
export function moverElContado(valor: string | undefined, cuanto: number): string {
  const antes = Number(valor ?? '')
  const base = valor === undefined || valor.trim() === '' || !Number.isFinite(antes) ? 0 : antes
  return String(Math.max(0, Math.round((base + cuanto) * 1000) / 1000))
}

/**
 * SI LO QUE LLEGÓ AL CAMPO DE LA CANTIDAD ES UN CÓDIGO DE BARRAS. Después de
 * "Contar" el foco queda en el número; si el que cuenta toma la pistola y
 * escanea, el código cae ahí y la cantidad pasa a ser 7.800.000.000.028. Nadie
 * cuenta diez millones de algo en un estante: ocho dígitos o más es una lectura.
 */
export function pareceUnCodigo(texto: string): boolean {
  return texto.replace(/\D/g, '').length >= 8 && /^[\d\s.]+$/.test(texto.trim())
}

/** De a cuánto suben el "+" y el "−": de a uno, también lo que se pesa (un kilo). */
export const PASO_DEL_BOTON = 1

/** "latas", "unidades", "kilos": cómo se dice la unidad en que se cuenta. */
export function enQueSeCuenta(producto: Pick<FilaParaContar['producto'], 'unidad' | 'presentaciones'>): string {
  const deAUna = (producto.presentaciones ?? []).find((p) => p.equivalencia === 1 && p.nombre.trim() !== '')
  if (deAUna) return plural(deAUna.nombre.trim().toLowerCase())
  const u = producto.unidad.trim().toLowerCase()
  const conocidas: Record<string, string> = {
    un: 'unidades',
    und: 'unidades',
    unidad: 'unidades',
    kg: 'kilos',
    g: 'gramos',
    gr: 'gramos',
    lt: 'litros',
    l: 'litros',
    ml: 'mililitros',
    mt: 'metros',
    m: 'metros',
    cm: 'centímetros',
  }
  return conocidas[u] ?? (u === '' ? 'unidades' : plural(u))
}

function plural(palabra: string): string {
  if (palabra.endsWith('s')) return palabra
  return /[aeiouáéó]$/.test(palabra) ? `${palabra}s` : `${palabra}es`
}

/**
 * LA LÍNEA CHICA DE LAS PRESENTACIONES: "Cuenta en latas: un six-pack son 6".
 *
 * El stock se lleva en la unidad base: el que cuenta tres six-packs y anota 3
 * deja el sistema con 3 latas en vez de 18. Se recuerda debajo del nombre, y
 * el escáner ya suma lo que trae la presentación cuyo código lee. `null` si el
 * producto no tiene otra presentación que la de a uno.
 */
export function notaDePresentaciones(
  producto: Pick<FilaParaContar['producto'], 'unidad' | 'presentaciones'>,
): string | null {
  const otras = (producto.presentaciones ?? []).filter((p) => p.equivalencia > 0 && p.equivalencia !== 1)
  if (otras.length === 0) return null
  const enPalabras = otras
    .slice(0, 2)
    .map((p) => {
      const nombre = p.nombre.trim().toLowerCase()
      const articulo = /a$/.test(nombre) ? 'una' : 'un'
      const cuanto = p.equivalencia.toLocaleString('es-CL', { maximumFractionDigits: 3 })
      return `${articulo} ${nombre} son ${cuanto}`
    })
    .join(', ')
  return `Cuenta en ${enQueSeCuenta(producto)}: ${enPalabras}`
}

/** Si los botones y el campo cuentan de a uno o aceptan decimales. */
export function seCuentaDeAUno(unidad: string): boolean {
  return !sePesaOMide(unidad)
}

export interface LineaParaMandar {
  productoId: string
  contado: number
  momento: string
  /** La clave del intento con que va: la del número si ya se mandó, si no la del borrador. */
  clave: string
}

/**
 * LO QUE SE MANDA AL TERMINAR: lo escrito de esos productos (un estante, o
 * todos con "Guardar todo lo contado"), separado de lo que ya venció.
 *
 * `momento` es el de la primera fila que se contó, o sea cuándo se empezó a
 * contar ese estante. Cada línea va además con su propia hora, que es la que
 * usa el servidor: lo vendido después de contar esa fila se respeta.
 */
export function loQueSeManda(
  contados: Record<string, Contado>,
  ids: ReadonlySet<string> | null,
  ahora: Date,
  claveDelBorrador = '',
): { lineas: LineaParaMandar[]; vencidas: number; momento: string | null } {
  const todas = contadosValidos(contados).filter((l) => ids === null || ids.has(l.productoId))
  const lineas = todas
    .filter((l) => !contadoVencido(l.momento, ahora))
    .map((l) => ({ ...l, clave: contados[l.productoId]?.clave ?? claveDelBorrador }))
  const momento = lineas.reduce<string | null>((min, l) => (min === null || l.momento < min ? l.momento : min), null)
  return { lineas, vencidas: todas.length - lineas.length, momento }
}

/**
 * UNA PETICIÓN POR CLAVE. Lo que se manda por primera vez va con la clave del
 * borrador; lo que ya se había mandado y no se supo si entró, con la suya. En
 * el orden en que vienen.
 */
export function enIntentos(
  lineas: readonly LineaParaMandar[],
): Array<{ clave: string; momento: string; lineas: LineaParaMandar[] }> {
  const porClave = new Map<string, LineaParaMandar[]>()
  for (const l of lineas) porClave.set(l.clave, [...(porClave.get(l.clave) ?? []), l])
  return [...porClave.entries()].map(([clave, deLaClave]) => ({
    clave,
    momento: deLaClave.reduce((min, l) => (l.momento < min ? l.momento : min), deLaClave[0].momento),
    lineas: deLaClave,
  }))
}

/**
 * EL BORRADOR JUSTO ANTES DE MANDAR: cada número que sale queda con la clave
 * con que va (#109). Si la respuesta no llega, el reintento de ese mismo
 * número va con la misma clave; si se corrige, el número nuevo no la lleva.
 */
export function borradorAntesDeMandar(borrador: BorradorDelConteo, mandadas: readonly LineaParaMandar[]): BorradorDelConteo {
  const contados = { ...borrador.contados }
  for (const l of mandadas) {
    const c = contados[l.productoId]
    if (c !== undefined && c.momento === l.momento) contados[l.productoId] = { ...c, clave: l.clave }
  }
  return { ...borrador, contados }
}

/** Lo que el servidor confirma que quedó: corregido, calzaba, o ya estaba de antes. */
const CONFIRMADO = new Set(['corregido', 'coincide', 'ya-estaba'])

/**
 * EL BORRADOR DESPUÉS DE MANDAR, haya llegado toda la respuesta o solo parte
 * (las tandas que alcanzaron a volver). Lo que el servidor CONFIRMÓ pasa a
 * "guardado" (el estante sigue diciendo que está contado) y sale de lo
 * escrito. Lo demás se queda escrito: lo que no se pudo, para corregirlo, y lo
 * que no tuvo respuesta, con su clave para el reintento.
 *
 * NADA DICE "GUARDADO" SIN QUE EL SERVIDOR LO CONFIRME (revisión del
 * 28-11-2026, #109). Antes todo lo que no venía marcado como fallido se daba
 * por guardado, también lo de la tanda que se cortó.
 *
 * La clave del borrador se renueva SIEMPRE: lo que se escriba después es un
 * número nuevo y va con otra. Con la misma clave, corregir un producto que ya
 * había entrado salía "ya estaba" y la corrección se perdía; lo que se mandó y
 * no se supo si entró conserva la suya en el número (`borradorAntesDeMandar`).
 */
export function borradorDespuesDeMandar(
  borrador: BorradorDelConteo,
  resultado: { lineas: Array<{ productoId: string; contado: number; estado: string }> },
  mandadas: readonly LineaParaMandar[],
  claveNueva: () => string,
  ahora: Date,
): BorradorDelConteo {
  const confirmados = new Set(resultado.lineas.filter((l) => CONFIRMADO.has(l.estado)).map((l) => l.productoId))
  const entraron = mandadas.filter((l) => confirmados.has(l.productoId))
  // Solo se borra lo escrito si sigue siendo lo que se mandó: lo que se
  // corrigió mientras se guardaba es un número nuevo y se queda por mandar.
  const quitar = new Set(
    entraron.filter((l) => borrador.contados[l.productoId]?.momento === l.momento).map((l) => l.productoId),
  )
  const guardados: Record<string, Guardado> = { ...(borrador.guardados ?? {}) }
  for (const l of entraron) guardados[l.productoId] = { contado: l.contado, momento: ahora.toISOString() }
  return {
    clave: claveNueva(),
    contados: Object.fromEntries(Object.entries(borrador.contados).filter(([id]) => !quitar.has(id))),
    guardados,
  }
}

/**
 * LO GUARDADO HACE MÁS DE SIETE DÍAS YA NO ES DE ESTA TOMA: se olvida al abrir
 * la pantalla, para que el conteo del mes que viene no empiece con los estantes
 * en "Listo".
 */
export function olvidarGuardadosViejos(borrador: BorradorDelConteo, ahora: Date): BorradorDelConteo {
  if (borrador.guardados === undefined) return borrador
  const vigentes = Object.entries(borrador.guardados).filter(([, g]) => !contadoVencido(g.momento, ahora))
  return { ...borrador, guardados: Object.fromEntries(vigentes) }
}

/** Un producto que el conteo va a cambiar: cómo estaba y cómo queda. */
export interface CambioDelConteo {
  productoId: string
  nombre: string
  unidad: string
  sistema: number
  contado: number
  /** Lo que mueve a costo, sin signo; `null` si el producto no tiene costo. */
  pesos: number | null
}

/**
 * LO QUE "TERMINAR Y AJUSTAR" VA A CAMBIAR (revisión del 28-11-2026, #108).
 *
 * Terminar un estante ajustaba de una, sin mostrar nada: una fila que se abrió
 * y quedó en 0 dejaba el producto en 0. En la prueba pasó con la cerveza: -48
 * unidades, $33.600. Estos son los productos que cambian, del que más dinero
 * mueve al que menos (los sin costo al final, por lo que cambian en unidades).
 */
export function cambiosDelConteo(
  lineas: readonly Pick<LineaParaMandar, 'productoId' | 'contado'>[],
  filas: ReadonlyMap<string, { producto: { nombre: string; unidad: string; costo?: number | null }; sistema: number }>,
): CambioDelConteo[] {
  const cambios: CambioDelConteo[] = []
  for (const l of lineas) {
    const fila = filas.get(l.productoId)
    if (fila === undefined) continue
    const diferencia = Math.round((l.contado - fila.sistema) * 1000) / 1000
    if (diferencia === 0) continue
    const costo = fila.producto.costo
    cambios.push({
      productoId: l.productoId,
      nombre: fila.producto.nombre,
      unidad: fila.producto.unidad,
      sistema: fila.sistema,
      contado: l.contado,
      pesos: costo === null || costo === undefined ? null : Math.round(Math.abs(diferencia) * costo),
    })
  }
  return cambios.sort(
    (a, b) =>
      (b.pesos ?? -1) - (a.pesos ?? -1) || Math.abs(b.contado - b.sistema) - Math.abs(a.contado - a.sistema),
  )
}

/**
 * Más de esto a costo pide confirmar: el mismo número con que el servidor le
 * avisa al dueño de una diferencia grande (`diferencia-grande.ts`).
 */
export const PESOS_QUE_PIDEN_CONFIRMAR = 20000

/**
 * SI TERMINAR EL ESTANTE PREGUNTA ANTES. Terminar va de una (Danilo,
 * 25-10-2026: un aviso por estante era un paso más cada vez), salvo que el
 * cambio sea grande: algún producto que tenía stock queda en 0 (la fila que se
 * abrió y no se escribió), o lo que se mueve pasa de $20.000 a costo.
 */
export function pideConfirmar(cambios: readonly CambioDelConteo[]): boolean {
  if (cambios.some((c) => c.contado === 0 && c.sistema > 0)) return true
  return cambios.reduce((suma, c) => suma + (c.pesos ?? 0), 0) > PESOS_QUE_PIDEN_CONFIRMAR
}

/** "Cerveza: 48 → 0", uno por renglón, hasta `cuantos`, y "y 3 más". */
export function textoDeLosCambios(cambios: readonly CambioDelConteo[], cuantos = 8): string {
  const lista = cambios
    .slice(0, cuantos)
    .map((c) => {
      const dinero = c.pesos === null ? '' : ` (${c.contado < c.sistema ? 'faltan' : 'sobran'} ${clp(c.pesos)})`
      return `${c.nombre}: ${cantidad(c.sistema, c.unidad)} → ${cantidad(c.contado, c.unidad)}${dinero}`
    })
  const resto = cambios.length - lista.length
  return [...lista, ...(resto > 0 ? [`y ${resto} ${resto === 1 ? 'producto más' : 'productos más'}`] : [])].join('\n')
}
