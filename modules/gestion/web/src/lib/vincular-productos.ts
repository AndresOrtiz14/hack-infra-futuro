import type { Presentacion } from '../api/productos'
import { paraComparar } from './buscar'
import { cantidad as cantidadEscrita, clp } from './format'
import { presentacionesDe } from './presentaciones'
import { sePesaOMide } from './unidades'

/**
 * VINCULAR PRODUCTOS: LA LATA, EL SIX PACK Y LA CAJA CARGADOS APARTE.
 *
 * La botillería que llegó antes de las presentaciones tiene "Cerveza Cristal
 * lata 350 cc", "Cristal six pack lata" y "Cristal caja 24 latas" como tres
 * productos, cada uno con su stock. Juntarlos se hacía desde la ficha de cada
 * pack, de a uno, bajando hasta el final (ver `JuntarComoPresentacion`). Con
 * doscientos packs eran doscientas fichas abiertas.
 *
 * Acá vive lo que se puede probar sin montar la pantalla:
 *
 * - LEER EL NOMBRE: qué palabra de empaque trae ("six", "caja", "x 12",
 *   "24 latas") y cuántas unidades dice que trae. Lo que queda es el nombre del
 *   producto en sí.
 * - SUGERIR GRUPOS: cada pack se cuelga del producto suelto (el que no tiene
 *   palabra de empaque) cuyo nombre contiene todas sus palabras. Si dos sueltos
 *   calzan igual de bien (la lata de 350 y la de 470), no se adivina: ese pack
 *   queda para elegirlo a mano.
 * - ARMAR LO QUE SE MANDA, decir cómo va a quedar (las presentaciones y el
 *   stock convertido) y mandar las fichas de a una, contando cuáles quedaron.
 *
 * NADA SE JUNTA SIN QUE LA PERSONA LO REVISE: esto solo propone. Juntar
 * desactiva la ficha del pack y le pasa su stock a la lata; equivocarse de lata
 * se arregla, pero a mano.
 */

/** Lo que se mira de un producto para vincularlo. */
export interface ProductoVinculable {
  id: string
  nombre: string
  precio: number
  activo: boolean
  sePrepara?: boolean
  unidad?: string | null
  codigo?: string | null
  presentaciones?: Presentacion[] | null
}

/** Las palabras de empaque que reconoce, con cómo se dicen en pantalla. */
export type ClaseDeEmpaque = 'six' | 'pack' | 'caja' | 'display' | 'fardo' | 'bandeja' | 'bulto' | 'docena' | 'media-docena'

const ROTULO: Record<ClaseDeEmpaque, { singular: string; plural: string }> = {
  six: { singular: 'Six pack', plural: 'six packs' },
  pack: { singular: 'Pack', plural: 'packs' },
  caja: { singular: 'Caja', plural: 'cajas' },
  display: { singular: 'Display', plural: 'displays' },
  fardo: { singular: 'Fardo', plural: 'fardos' },
  bandeja: { singular: 'Bandeja', plural: 'bandejas' },
  bulto: { singular: 'Bulto', plural: 'bultos' },
  docena: { singular: 'Docena', plural: 'docenas' },
  'media-docena': { singular: 'Media docena', plural: 'medias docenas' },
}

/** La palabra escrita y la clase. "cj" y "cja" son como escribe la caja el proveedor. */
const PALABRAS_DE_EMPAQUE: Record<string, ClaseDeEmpaque> = {
  pack: 'pack',
  sixpack: 'six',
  caja: 'caja',
  cj: 'caja',
  cja: 'caja',
  display: 'display',
  fardo: 'fardo',
  bandeja: 'bandeja',
  bulto: 'bulto',
}

/**
 * Lo que viene después del número cuando dice cuántas trae: "24 latas",
 * "12 un". Solo en plural o abreviado: "lata 350" es la lata, no un pack.
 */
const UNIDADES_QUE_CUENTAN = new Set([
  'u',
  'un',
  'und',
  'unid',
  'unids',
  'unidades',
  'latas',
  'botellas',
  'botellines',
  'sobres',
  'piezas',
])

/**
 * LOS ENVASES: cuentan para elegir entre dos sueltos parecidos, pero no son
 * obligatorios. "Coca Cola botella 1,5 L pack 6" sigue siendo el pack de la
 * "Coca Cola 1,5 L", aunque la ficha suelta no diga botella.
 */
const ENVASES = new Set(['lata', 'botella', 'botellin', 'tarro'])

/** Palabras que no distinguen un producto de otro. "sin" no va: "sin azúcar" sí distingue. */
const RELLENO = new Set(['de', 'del', 'la', 'las', 'el', 'los', 'con', 'y', 'en', 'para', 'x', 'u', 'un', 'c'])

/** Los tamaños se juntan en una sola palabra con la unidad pareja: "350 cc", "350cc" y "350 ml" son "350ml". */
const UNIDAD_DE_TAMANO: Record<string, string> = {
  cc: 'ml',
  ml: 'ml',
  l: 'l',
  lt: 'l',
  lts: 'l',
  litro: 'l',
  litros: 'l',
  g: 'g',
  gr: 'g',
  grs: 'g',
  gramo: 'g',
  gramos: 'g',
  kg: 'kg',
  kgs: 'kg',
  kilo: 'kg',
  kilos: 'kg',
}
const TAMANO = new RegExp(`(\\d+(?:,\\d+)?) ?(${Object.keys(UNIDAD_DE_TAMANO).join('|')})(?![a-z0-9])`, 'g')

/** El empaque que dice el nombre, y cuántas unidades trae si lo dice. */
export interface EmpaqueLeido {
  clase: ClaseDeEmpaque
  /** "Six pack", "Caja". */
  rotulo: string
  /** 6, 24; `null` si el nombre no lo dice ("Cristal caja"). */
  trae: number | null
}

export interface NombreLeido {
  /** Las palabras que quedan, sin el empaque ni el relleno, en singular. */
  palabras: string[]
  /** El empaque, o `null` si es el producto suelto. */
  empaque: EmpaqueLeido | null
}

/** "alfajores" y "alfajor" son la misma palabra; "latas" y "lata" también. Basta con que sea parejo. */
function singular(palabra: string): string {
  if (/\d/.test(palabra)) return palabra
  if (palabra.length > 4 && palabra.endsWith('es') && 'rlndj'.includes(palabra[palabra.length - 3])) {
    return palabra.slice(0, -2)
  }
  if (palabra.length > 3 && palabra.endsWith('s') && !palabra.endsWith('ss')) return palabra.slice(0, -1)
  return palabra
}

const ENTERO = /^\d+$/
/** Un número que puede ser cuántas trae: más de una y nada absurdo. */
function cuenta(palabra: string | undefined): number | null {
  if (palabra === undefined || !ENTERO.test(palabra)) return null
  const n = Number(palabra)
  return n >= 2 && n <= 1000 ? n : null
}

/**
 * LEER EL NOMBRE. Sin tildes ni mayúsculas, los tamaños pegados a su unidad
 * ("1,5l", "350ml") y lo pegado separado ("x12", "6pack", "cj24"). Después se
 * recorre palabra por palabra sacando el empaque y la cantidad.
 */
export function leerNombre(nombre: string): NombreLeido {
  const texto = paraComparar(nombre)
    // El punto decimal del tamaño se escribe como coma: "1.5 L" es "1,5 L".
    .replace(/(\d)\.(\d)/g, '$1,$2')
    .replace(/[^a-z0-9, ]/g, ' ')
    .replace(/,(?!\d)|(?<!\d),/g, ' ')
    .replace(/\b(x|pack|caja|cj|cja|display|fardo|bandeja|bulto)(\d+)\b/g, '$1 $2')
    .replace(/\b(\d+)(pack|un|u|und|unid|latas|botellas)\b/g, '$1 $2')
    .replace(/\bsix ?-?pack\b/g, 'sixpack')
    .replace(TAMANO, (_, numero: string, unidad: string) => ` ${numero}${UNIDAD_DE_TAMANO[unidad]} `)
  const t = texto.split(' ').filter((p) => p !== '')
  const tieneTamano = t.some((p) => /^\d+(,\d+)?(ml|l|g|kg)$/.test(p))

  const palabras: string[] = []
  let clase: ClaseDeEmpaque | null = null
  let traeDelEmpaque: number | null = null
  let traeSuelta: number | null = null

  for (let i = 0; i < t.length; i++) {
    const p = t[i]
    if (p === 'six' || p === 'sixpack') {
      clase = 'six'
      if (t[i + 1] === 'pack') i++
      continue
    }
    if (p === 'media' && t[i + 1] === 'docena') {
      clase = 'media-docena'
      i++
      continue
    }
    if (p === 'docena') {
      clase = 'docena'
      continue
    }
    const deEmpaque = PALABRAS_DE_EMPAQUE[p]
    if (deEmpaque !== undefined) {
      // "pack 6", "caja de 24", "caja x 12 latas": el número que sigue es cuántas trae.
      let j = i + 1
      if (t[j] === 'de' || t[j] === 'x') j++
      const n = cuenta(t[j])
      if (n !== null) {
        traeDelEmpaque = n
        i = j
        if (UNIDADES_QUE_CUENTAN.has(t[i + 1] ?? '')) i++
      } else if (deEmpaque === 'caja' && tieneTamano) {
        // "Leche Colún caja 1 L", "Vino Gato caja 1 L": la caja es el envase
        // (la de cartón), no una caja de varias. Es el producto suelto.
        palabras.push('caja')
        continue
      }
      if (clase === null || clase === 'pack') clase = deEmpaque
      continue
    }
    const n = cuenta(p)
    if (n !== null) {
      // "6 pack", "12 un", "24 latas".
      const siguiente = t[i + 1] ?? ''
      if (PALABRAS_DE_EMPAQUE[siguiente] !== undefined && cuenta(t[i + 2]) === null) {
        traeDelEmpaque = n
        continue
      }
      if (UNIDADES_QUE_CUENTAN.has(siguiente)) {
        traeSuelta = n
        i++
        continue
      }
    }
    if (p === 'x') {
      // "x 12", "x 12 un". "x 1kg" es el tamaño, y ya viene pegado a su unidad.
      const despues = cuenta(t[i + 1])
      if (despues !== null) {
        traeSuelta = despues
        i++
        if (UNIDADES_QUE_CUENTAN.has(t[i + 1] ?? '')) i++
      }
      continue
    }
    if (RELLENO.has(p)) continue
    palabras.push(singular(p))
  }

  const fijo = clase === 'six' ? 6 : clase === 'docena' ? 12 : clase === 'media-docena' ? 6 : null
  const trae = traeDelEmpaque ?? traeSuelta ?? fijo
  if (clase === null && traeSuelta !== null) clase = 'pack'
  return {
    palabras,
    empaque: clase === null ? null : { clase, rotulo: ROTULO[clase].singular, trae },
  }
}

/** ¿Se puede vincular? Activo, con stock propio y sin presentaciones todavía. */
export function sePuedeSugerir(p: ProductoVinculable): boolean {
  return p.activo && !p.sePrepara && presentacionesDe(p).length === 0
}

/** Un pack o una caja propuesto para un suelto. */
export interface PackSugerido<P extends ProductoVinculable> {
  producto: P
  empaque: EmpaqueLeido
}

export interface GrupoSugerido<P extends ProductoVinculable> {
  suelto: P
  /** Del más chico al más grande; los que no dicen cuántas traen, al final. */
  packs: PackSugerido<P>[]
}

/**
 * LOS GRUPOS SUGERIDOS. Cada producto se lee una vez y los sueltos se indexan
 * por palabra: para cada pack se miran solo los sueltos que tienen su palabra
 * menos repetida. Con dos mil productos son unos milisegundos.
 */
export function gruposSugeridos<P extends ProductoVinculable>(productos: readonly P[]): GrupoSugerido<P>[] {
  const sueltos: Array<{ producto: P; palabras: Set<string>; primera: string }> = []
  const packs: Array<{ producto: P; leido: NombreLeido; empaque: EmpaqueLeido }> = []
  for (const p of productos) {
    if (!sePuedeSugerir(p)) continue
    const leido = leerNombre(p.nombre)
    if (leido.empaque === null) {
      sueltos.push({ producto: p, palabras: new Set(leido.palabras), primera: leido.palabras[0] ?? '' })
    }
    else packs.push({ producto: p, leido, empaque: leido.empaque })
  }

  const porPalabra = new Map<string, number[]>()
  sueltos.forEach((s, i) => {
    for (const palabra of s.palabras) {
      const lista = porPalabra.get(palabra)
      if (lista === undefined) porPalabra.set(palabra, [i])
      else lista.push(i)
    }
  })

  const grupos = new Map<number, PackSugerido<P>[]>()
  for (const pack of packs) {
    const obligatorias = [...new Set(pack.leido.palabras.filter((p) => !ENVASES.has(p)))]
    const envases = pack.leido.palabras.filter((p) => ENVASES.has(p))
    // Con solo números ("caja 24 latas 350 cc") cualquier cosa de 350 calzaría.
    if (!obligatorias.some((p) => /[a-z]{3,}/.test(p))) continue
    const listas = obligatorias.map((p) => porPalabra.get(p) ?? [])
    const masCorta = listas.reduce((a, b) => (b.length < a.length ? b : a))
    let mejor: { indice: number; envases: number; sobran: number } | null = null
    let empate = false
    for (const i of masCorta) {
      const s = sueltos[i]
      if (!obligatorias.every((p) => s.palabras.has(p))) continue
      // LO QUE EL SUELTO DICE DE MÁS solo puede ser el tamaño, el envase o la
      // primera palabra ("Cerveza" Cristal lata 350 cc). Cualquier otra cosa
      // es otro producto: "Coca Cola Zero 1,5 L" no es la del "Coca Cola 1,5 L
      // pack 6", aunque sea el único suelto que calza.
      const sobrantes = [...s.palabras].filter((p) => !ENVASES.has(p) && !obligatorias.includes(p))
      if (!sobrantes.every((p) => /\d/.test(p) || p === 'caja' || p === s.primera)) continue
      const deEnvase = envases.filter((e) => s.palabras.has(e)).length
      const sobran = sobrantes.length
      if (mejor === null || deEnvase > mejor.envases || (deEnvase === mejor.envases && sobran < mejor.sobran)) {
        mejor = { indice: i, envases: deEnvase, sobran }
        empate = false
      } else if (deEnvase === mejor.envases && sobran === mejor.sobran) {
        empate = true
      }
    }
    // Dos sueltos que calzan igual de bien: no se adivina cuál es.
    if (mejor === null || empate) continue
    const lista = grupos.get(mejor.indice) ?? []
    lista.push({ producto: pack.producto, empaque: pack.empaque })
    grupos.set(mejor.indice, lista)
  }

  return [...grupos.entries()]
    .map(([i, lista]) => ({
      suelto: sueltos[i].producto,
      packs: lista.sort((a, b) => (a.empaque.trae ?? Infinity) - (b.empaque.trae ?? Infinity)),
    }))
    .sort((a, b) => a.suelto.nombre.localeCompare(b.suelto.nombre, 'es', { sensitivity: 'base' }))
}

/** Cómo se dice el suelto: "Lata suelta", "Botella suelta" o "Unidad". */
export function comoSeDiceElSuelto(nombre: string): string {
  const { palabras } = leerNombre(nombre)
  if (palabras.includes('lata')) return 'Lata suelta'
  if (palabras.includes('botella') || palabras.includes('botellin')) return 'Botella suelta'
  return 'Unidad'
}

/** "Lata suelta · Six pack (trae 6) · Caja (trae 24)". */
export function resumenDelGrupo(grupo: GrupoSugerido<ProductoVinculable>): string {
  return [
    comoSeDiceElSuelto(grupo.suelto.nombre),
    ...grupo.packs.map(({ empaque }) =>
      empaque.trae === null ? `${empaque.rotulo} (falta cuánto trae)` : `${empaque.rotulo} (trae ${empaque.trae})`,
    ),
  ].join(' · ')
}

// ---------- La ventana de revisar ----------

/** Una fila de "Sus packs y cajas", tal cual está en los campos. */
export interface FilaDeVinculo {
  /** Para la `key` de React: dos filas vacías no se pueden distinguir por la ficha. */
  clave: string
  /** La ficha que va adentro, o '' si todavía no se eligió. */
  fichaId: string
  /** Cuánto trae, como lo entrega `CampoCantidad` ("6", "0.5"). */
  trae: string
  /** En pesos, como lo entrega `CampoPesos` ("5490"). Vacío = el precio de la ficha. */
  precio: string
}

let siguienteClave = 0
function claveNueva(): string {
  siguienteClave += 1
  return `fila-${siguienteClave}`
}

/** Una fila vacía, para "+ Agregar otra ficha" y "Elegir a mano". */
export function filaVacia(): FilaDeVinculo {
  return { clave: claveNueva(), fichaId: '', trae: '', precio: '' }
}

/** La fila con lo que se lee de la ficha: cuántas trae si el nombre lo dice, y su precio. */
export function filaPropuesta(ficha: ProductoVinculable, clave: string = claveNueva()): FilaDeVinculo {
  const trae = leerNombre(ficha.nombre).empaque?.trae ?? null
  return { clave, fichaId: ficha.id, trae: trae === null ? '' : String(trae), precio: String(ficha.precio) }
}

/** Las filas para revisar un grupo sugerido. */
export function filasDelGrupo(grupo: GrupoSugerido<ProductoVinculable>): FilaDeVinculo[] {
  return grupo.packs.map(({ producto }) => filaPropuesta(producto))
}

/**
 * CÓMO SE VA A LLAMAR LA PRESENTACIÓN: "Six pack", "Caja de 24". Es lo que
 * sale en Vender y en la boleta, entre paréntesis después del producto
 * ("Cerveza Cristal lata 350 cc (Caja de 24)"). Si el nombre no dice el
 * empaque, va el nombre de la ficha entero, como al juntar desde la ficha.
 */
export function nombreDeLaPresentacion(nombreDeLaFicha: string, trae: number): string {
  const { empaque } = leerNombre(nombreDeLaFicha)
  if (empaque === null) return nombreDeLaFicha.trim()
  if (empaque.clase === 'six' && trae === 6) return 'Six pack'
  if (empaque.clase === 'docena' && trae === 12) return 'Docena'
  if (empaque.clase === 'media-docena' && trae === 6) return 'Media docena'
  return `${empaque.rotulo} de ${cantidadEscrita(trae)}`
}

/** Lo que se le manda a `productosApi.juntar` por cada ficha. */
export interface PedidoDeJuntar<P extends ProductoVinculable> {
  ficha: P
  body: {
    productoBaseId: string
    nombre: string
    equivalencia: number
    precio: number | null
    paraVender: boolean
    paraComprar: boolean
  }
}

export type PlanDeVinculo<P extends ProductoVinculable> =
  | { ok: true; pedidos: PedidoDeJuntar<P>[] }
  | { ok: false; problema: string }

/** "latas", "unidades", "kg": en qué se cuenta el suelto. */
export function unidadDelSuelto(base: ProductoVinculable, cuantas = 2): string {
  if (sePesaOMide(base.unidad)) return (base.unidad ?? '').trim()
  const como = comoSeDiceElSuelto(base.nombre)
  const uno = cuantas === 1
  if (como === 'Lata suelta') return uno ? 'lata' : 'latas'
  if (como === 'Botella suelta') return uno ? 'botella' : 'botellas'
  return uno ? 'unidad' : 'unidades'
}

/**
 * LO QUE SE MANDA, o el problema dicho en palabras. Las filas sin ficha se
 * ignoran: es el "+ Agregar otra ficha" que se tocó de más.
 */
export function planDeVinculo<P extends ProductoVinculable>(input: {
  base: P | null
  filas: readonly FilaDeVinculo[]
  productos: ReadonlyMap<string, P>
  paraComprar: boolean
}): PlanDeVinculo<P> {
  const { base } = input
  if (base === null) return { ok: false, problema: 'Elige el producto suelto, el más chico.' }
  const pedidos: PedidoDeJuntar<P>[] = []
  const vistas = new Set<string>()
  for (const fila of input.filas) {
    if (fila.fichaId === '') continue
    const ficha = input.productos.get(fila.fichaId)
    if (ficha === undefined) return { ok: false, problema: 'Una de las fichas ya no está en tu lista. Quítala y elige otra.' }
    if (ficha.id === base.id) {
      return { ok: false, problema: `"${ficha.nombre}" es el producto suelto: no puede ir también como pack.` }
    }
    if (vistas.has(ficha.id)) return { ok: false, problema: `"${ficha.nombre}" está dos veces: quita una.` }
    vistas.add(ficha.id)
    const trae = Number(fila.trae)
    if (fila.trae.trim() === '' || !Number.isFinite(trae) || trae <= 0) {
      return { ok: false, problema: `Escribe cuántas ${unidadDelSuelto(base)} trae "${ficha.nombre}".` }
    }
    const precio = fila.precio.trim() === '' ? null : Math.round(Number(fila.precio))
    if (precio !== null && (!Number.isFinite(precio) || precio < 0)) {
      return { ok: false, problema: `El precio de "${ficha.nombre}" no se entiende.` }
    }
    pedidos.push({
      ficha,
      body: {
        productoBaseId: base.id,
        nombre: nombreDeLaPresentacion(ficha.nombre, trae),
        equivalencia: trae,
        precio,
        paraVender: true,
        paraComprar: input.paraComprar,
      },
    })
  }
  if (pedidos.length === 0) return { ok: false, problema: 'Elige al menos un pack o una caja de este producto.' }
  return { ok: true, pedidos }
}

/** "Así va a quedar". */
export interface AsiVaAQuedar {
  /** "Unidad · $990", "Six pack de 6 · $5.490". */
  presentaciones: string[]
  /** "Stock: 36 latas + 4 six packs + 2 cajas = 108 latas", o `null` si no se sabe el stock. */
  stock: { cuenta: string; total: string } | null
}

/** Cómo se cuenta una ficha de pack en la suma del stock: "4 six packs", "1 caja". */
function cuantosPacks(nombreDeLaFicha: string, n: number): string {
  const { empaque } = leerNombre(nombreDeLaFicha)
  const numero = cantidadEscrita(n)
  if (empaque === null) return `${numero} ${nombreDeLaFicha.trim()}`
  const r = ROTULO[empaque.clase]
  return `${numero} ${n === 1 ? r.singular.toLowerCase() : r.plural}`
}

/**
 * LO QUE VA A QUEDAR, con lo que ya está en los campos. `stockDe` dice cuánto
 * hay de cada ficha en este local (`null` sin permiso de Stock: ahí no se dice
 * nada del stock en vez de inventar ceros).
 */
export function asiVaAQuedar<P extends ProductoVinculable>(input: {
  base: P
  pedidos: readonly PedidoDeJuntar<P>[]
  stockDe: ((productoId: string) => number) | null
}): AsiVaAQuedar {
  const { base, pedidos, stockDe } = input
  const presentaciones = [
    `Unidad · ${clp(base.precio)}`,
    ...presentacionesDe(base).map((p) => `${p.nombre} · ${clp(p.precioDeVenta)}`),
    ...pedidos.map(({ ficha, body }) => {
      const trae = cantidadEscrita(body.equivalencia)
      const empaque = leerNombre(ficha.nombre).empaque
      // "Caja de 24" ya dice cuántas trae; "Six pack" y el nombre entero de la ficha, no.
      const nombre =
        empaque === null ? `${body.nombre} (trae ${trae})` : body.nombre === 'Six pack' ? `Six pack de ${trae}` : body.nombre
      return `${nombre} · ${clp(body.precio ?? ficha.precio)}`
    }),
  ]
  if (stockDe === null) return { presentaciones, stock: null }
  const enLaBase = stockDe(base.id)
  let total = enLaBase
  const partes = [`${cantidadEscrita(enLaBase)} ${unidadDelSuelto(base, enLaBase)}`]
  for (const { ficha, body } of pedidos) {
    const n = stockDe(ficha.id)
    total += n * body.equivalencia
    partes.push(cuantosPacks(ficha.nombre, n))
  }
  total = Math.round(total * 1000) / 1000
  return {
    presentaciones,
    stock: { cuenta: partes.join(' + '), total: `${cantidadEscrita(total)} ${unidadDelSuelto(base, total)}` },
  }
}

/** Cómo terminó el vincular: las que quedaron y las que no, con el motivo del servidor. */
export interface ResultadoDeVincular {
  quedaron: Array<{ id: string; nombre: string }>
  noQuedaron: Array<{ id: string; nombre: string; motivo: string }>
}

/**
 * DE A UNA, UNA DETRÁS DE OTRA. El servidor junta una ficha por vez (cada una
 * en su transacción), así que si la caja falla porque está en una promoción,
 * el six pack ya quedó. Se sigue con las demás y al final se dice cuáles
 * quedaron y cuáles no: la persona nunca queda sin saber qué pasó.
 */
export async function vincularUnaPorUna<P extends ProductoVinculable>(
  pedidos: readonly PedidoDeJuntar<P>[],
  juntar: (fichaId: string, body: PedidoDeJuntar<P>['body']) => Promise<unknown>,
): Promise<ResultadoDeVincular> {
  const resultado: ResultadoDeVincular = { quedaron: [], noQuedaron: [] }
  for (const { ficha, body } of pedidos) {
    try {
      await juntar(ficha.id, body)
      resultado.quedaron.push({ id: ficha.id, nombre: ficha.nombre })
    } catch (err) {
      resultado.noQuedaron.push({
        id: ficha.id,
        nombre: ficha.nombre,
        motivo: err instanceof Error && err.message.trim() !== '' ? err.message : 'no se pudo juntar',
      })
    }
  }
  return resultado
}
