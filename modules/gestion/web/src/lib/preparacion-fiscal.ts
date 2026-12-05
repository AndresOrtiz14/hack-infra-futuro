import type { CategoriaConModulos } from '../api/modulos'
import type { Faltante, PreparacionFiscal } from '../api/preparacion-fiscal'
import type { EstadoDeLasBoletas } from '../api/boletas'
import { lineaDeLasBoletas } from './boleta-ante-el-sii'

/**
 * QUÉ LE FALTA AL NEGOCIO PARA EMITIR, DICHO EN CRISTIANO.
 *
 * Hasta el 15-09-2026 la emisión se podía encender sin nada: sin datos del
 * emisor, sin certificado y sin folios. El Resumen decía "Facturación al día
 * con el SII" con solo tener el módulo encendido, y cada venta fallaba al
 * emitir sin que nadie lo notara hasta que preguntaba el contador.
 *
 * El servidor ahora dice qué falta (`GET /fiscal/preparacion`). Esto lo
 * convierte en lo que ve el comerciante: en qué orden, con qué palabras y a
 * dónde ir. Vive en `lib` para probarlo sin montar pantallas, y porque lo usan
 * tres: la pestaña SII, los primeros pasos y el Resumen, que no pueden decir
 * cosas distintas.
 */

/**
 * LOS PASOS, EN EL ORDEN EN QUE SE HACEN.
 *
 * No es alfabético ni el orden en que los manda el servidor: es el trámite. Los
 * folios se piden con el certificado, así que pedirle folios a quien todavía no
 * tiene certificado es mandarlo a un callejón.
 */
export const PASOS_DE_LA_EMISION: readonly Faltante[] = ['emisor', 'certificado', 'folios']

/** Los tres pasos, más el último: encenderla. */
export type PasoDeLaEmision = Faltante | 'encender'

export interface LoQueFalta {
  paso: Faltante
  /** Para una lista: "Certificado digital". */
  nombre: string
  /** Para completar la frase "te falta ...": "subir tu certificado digital". */
  queHacer: string
  /** Por qué hace falta, en una línea. */
  porQue: string
}

const NOMBRE: Record<PasoDeLaEmision, string> = {
  emisor: 'Datos fiscales',
  certificado: 'Certificado digital',
  folios: 'Folios',
  encender: 'Encender la emisión',
}

/** Cómo se llama cada paso, igual en la lista, en su tarjeta y en los avisos. */
export function nombreDelPaso(paso: PasoDeLaEmision): string {
  return NOMBRE[paso]
}

function queHacer(paso: Faltante, preparacion: PreparacionFiscal): string {
  // LA RESOLUCIÓN EN 0 ES LA DE PRUEBAS: "completar tus datos" no le dice nada
  // al que ya los tiene todos escritos. Lo que falta es eso, y se dice.
  if (paso === 'emisor' && preparacion.resolucionDePrueba === true) {
    return 'poner el número y la fecha de tu resolución del SII'
  }
  if (paso === 'emisor') return 'completar tus datos fiscales'
  if (paso === 'folios') return 'cargar folios'
  // VENCIDO NO ES LO MISMO QUE NO TENERLO: al que ya tiene uno, "súbelo" le
  // suena a que el sistema lo perdió. Lo que tiene que hacer es renovarlo.
  return preparacion.certificado === 'vencido'
    ? 'renovar tu certificado digital'
    : 'subir tu certificado digital'
}

function porQue(paso: Faltante, preparacion: PreparacionFiscal): string {
  if (paso === 'emisor' && preparacion.resolucionDePrueba === true) {
    return 'Quedó en 0, que es la de pruebas, y emitiendo de verdad con 0 el SII rechaza tus documentos. Están en tu carta de autorización del SII.'
  }
  if (paso === 'emisor') return 'El RUT, la razón social y la dirección con que salen tus documentos.'
  if (paso === 'folios') return 'Los números que el SII te autoriza. Sin folios no sale ningún documento.'
  return preparacion.certificado === 'vencido'
    ? 'El que tienes venció, y con uno vencido el SII rechaza todo.'
    : 'Es tu firma electrónica: sin ella el SII no acepta ningún documento.'
}

/**
 * Lo que dicen los datos, para cuando el servidor no llenó `faltantes`.
 *
 * No debería pasar, pero si pasa no se puede decir "listo" solo porque la lista
 * vino vacía: afirmar que la facturación está al día sin estarlo es justo lo
 * que este archivo existe para evitar.
 */
function faltaSegunLosDatos(paso: Faltante, preparacion: PreparacionFiscal): boolean {
  if (paso === 'emisor') return !preparacion.emisorCompleto
  if (paso === 'certificado') return preparacion.certificado !== 'vigente'
  return !Object.values(preparacion.folios ?? {}).some((disponibles) => disponibles > 0)
}

/**
 * Lo que falta, en el orden en que se hace. Vacío = no falta nada.
 *
 * Manda `faltantes`, que es lo que el servidor valida al encender. Un valor que
 * no conocemos se ignora: dibujarlo sería mostrar una clave interna.
 */
export function loQueFaltaParaEmitir(preparacion: PreparacionFiscal): LoQueFalta[] {
  const dichos = new Set(preparacion.faltantes ?? [])
  let pasos = PASOS_DE_LA_EMISION.filter((paso) => dichos.has(paso))
  if (pasos.length === 0 && !preparacion.listoParaEmitir) {
    pasos = PASOS_DE_LA_EMISION.filter((paso) => faltaSegunLosDatos(paso, preparacion))
  }
  return pasos.map((paso) => ({
    paso,
    nombre: NOMBRE[paso],
    queHacer: queHacer(paso, preparacion),
    porQue: porQue(paso, preparacion),
  }))
}

/** `true` si ese paso ya está hecho. */
export function pasoCumplido(preparacion: PreparacionFiscal, paso: Faltante): boolean {
  return !loQueFaltaParaEmitir(preparacion).some((f) => f.paso === paso)
}

/**
 * `true` si tiene todo para encender. Pide las dos cosas: que el servidor diga
 * que está listo y que no quede nada en la lista. Si se contradicen, no está.
 */
export function listaParaEncender(preparacion: PreparacionFiscal): boolean {
  return preparacion.listoParaEmitir && loQueFaltaParaEmitir(preparacion).length === 0
}

export type TonoDeLaEmision = 'ok' | 'alerta' | 'neutro'

export interface ResumenDeLaEmision {
  texto: string
  tono: TonoDeLaEmision
  /** A qué paso lleva tocarlo; `null` cuando no hay nada que hacer. */
  paso: PasoDeLaEmision | null
}

/**
 * LA LÍNEA DEL RESUMEN.
 *
 * "Facturación al día con el SII" SOLO cuando es verdad: la emisión encendida y
 * con todo lo que necesita. Con algo pendiente dice lo primero que falta, que
 * es lo único que se puede hacer ahora.
 *
 * El tono separa al que ya emite del que no: con la emisión encendida, que
 * falte algo significa ventas sin documento, y va en ámbar. Con la emisión
 * apagada es una tarea pendiente que el comerciante eligió postergar, y
 * pintarla de alerta sería asustarlo por algo que decidió él.
 *
 * `null` mientras no se sabe: sin respuesta del servidor no se afirma nada.
 *
 * TENER TODO CARGADO NO ES ESTAR AL DÍA. Decía "al día" con los tres pasos
 * hechos aunque hubiera ventas sin boleta o boletas trabadas sin llegar al SII,
 * que solo quedaban en el log del servidor. Con `boletas` (lo que contesta
 * `GET /fiscal/boletas/estado`) eso se dice primero. Sin `boletas` (un
 * servidor anterior) se dice lo de antes.
 */
export function resumenDeLaEmision(
  preparacion: PreparacionFiscal | null | undefined,
  encendida: boolean,
  boletas?: EstadoDeLasBoletas | null,
): ResumenDeLaEmision | null {
  if (!preparacion) return null
  if (listaParaEncender(preparacion)) {
    const problema = encendida ? lineaDeLasBoletas(boletas) : null
    if (problema !== null) return { texto: problema, tono: 'alerta', paso: null }
    return encendida
      ? { texto: 'Facturación al día con el SII', tono: 'ok', paso: null }
      : { texto: 'Boletas y facturas electrónicas: te falta encenderlas', tono: 'neutro', paso: 'encender' }
  }
  const tono: TonoDeLaEmision = encendida ? 'alerta' : 'neutro'
  const [primero] = loQueFaltaParaEmitir(preparacion)
  if (primero === undefined) {
    return { texto: 'Boletas y facturas electrónicas: revisa la pestaña SII', tono, paso: null }
  }
  return { texto: `Boletas y facturas electrónicas: te falta ${primero.queHacer}`, tono, paso: primero.paso }
}

/** El número de cada paso en la pestaña: 1 a 3 los de `PASOS_DE_LA_EMISION`, 4 encenderla. */
export function numeroDelPaso(paso: PasoDeLaEmision): number {
  return paso === 'encender' ? PASOS_DE_LA_EMISION.length + 1 : PASOS_DE_LA_EMISION.indexOf(paso) + 1
}

/**
 * "faltan los pasos 1 a 3", "faltan los pasos 1 y 3", "falta el paso 2".
 *
 * Con números y no con nombres porque va en una línea angosta (la lista lateral
 * de la pestaña), al lado de los mismos pasos numerados: el número se busca de
 * un vistazo y tres nombres seguidos no caben.
 */
export function pasosQueFaltan(numeros: number[]): string {
  const orden = [...new Set(numeros)].sort((a, b) => a - b)
  if (orden.length === 0) return ''
  if (orden.length === 1) return `falta el paso ${orden[0]}`
  const seguidos = orden.every((n, i) => i === 0 || n === orden[i - 1] + 1)
  if (seguidos && orden.length >= 3) return `faltan los pasos ${orden[0]} a ${orden[orden.length - 1]}`
  return `faltan los pasos ${orden.slice(0, -1).join(', ')} y ${orden[orden.length - 1]}`
}

export interface EstadoDeUnPaso {
  /** Lo que se lee al lado del paso: "Listo", "Pendiente", "Encendida". */
  texto: string
  tono: TonoDeLaEmision
  /** `true` solo cuando se puede poner el visto verde sin mentir. */
  hecho: boolean
}

/**
 * CÓMO ESTÁ CADA PASO, DICHO IGUAL EN LA LISTA Y EN LA LÍNEA PLEGADA.
 *
 * El caso que importa es el cuarto. La lista decía "Encender la emisión ·
 * Encendida" con visto verde mientras los pasos 1, 2 y 3 seguían pendientes y la
 * tarjeta de los datos fiscales avisaba que no salía ningún documento: el dueño
 * leía el visto y creía que ya emitía (auditoría de comodidad, 16-10-2026).
 * Encendida y sin lo necesario no es "lista": cada venta queda sin documento, y
 * eso va en ámbar y diciendo qué falta.
 *
 * Sin respuesta del servidor no se pone visto en nada: de encendida se sabe que
 * lo está, no que emita.
 */
export function estadoDeUnPaso(
  preparacion: PreparacionFiscal | null | undefined,
  encendida: boolean,
  paso: PasoDeLaEmision,
): EstadoDeUnPaso | null {
  if (paso !== 'encender') {
    if (!preparacion) return null
    return pasoCumplido(preparacion, paso)
      ? { texto: 'Listo', tono: 'ok', hecho: true }
      : { texto: 'Pendiente', tono: 'neutro', hecho: false }
  }
  if (!encendida) return { texto: 'Pendiente', tono: 'neutro', hecho: false }
  if (!preparacion) return { texto: 'Encendida', tono: 'neutro', hecho: false }
  if (listaParaEncender(preparacion)) return { texto: 'Encendida', tono: 'ok', hecho: true }
  const faltan = pasosQueFaltan(loQueFaltaParaEmitir(preparacion).map((f) => numeroDelPaso(f.paso)))
  return {
    texto: `Encendida, pero todavía no emite: ${faltan || 'revisa los pasos de arriba'}`,
    tono: 'alerta',
    hecho: false,
  }
}

/**
 * EL PASO QUE TOCA: el primero pendiente, o encenderla si ya está todo.
 *
 * Es el único que la pestaña muestra abierto. Con los cuatro abiertos a la vez
 * eran 1.300 palabras a la vista y el dueño no sabía por dónde empezar.
 * `null` cuando no queda nada que hacer, o cuando el servidor se contradice
 * (dice que no está listo y no dice qué falta): ahí no hay un paso que señalar.
 */
export function pasoQueToca(preparacion: PreparacionFiscal, encendida: boolean): PasoDeLaEmision | null {
  const [primero] = loQueFaltaParaEmitir(preparacion)
  if (primero !== undefined) return primero.paso
  if (!listaParaEncender(preparacion)) return null
  return encendida ? null : 'encender'
}

/** "datos fiscales, certificado digital y folios": la lista dicha en una frase. */
export function enUnaFrase(faltan: LoQueFalta[]): string {
  const nombres = faltan.map((f) => f.nombre.toLowerCase())
  if (nombres.length <= 1) return nombres.join('')
  return `${nombres.slice(0, -1).join(', ')} y ${nombres[nombres.length - 1]}`
}

/**
 * A DÓNDE LLEVA CADA PASO: la pestaña SII, parada en ese paso.
 *
 * La pestaña vive en el hash (`#sii`) y el paso en la búsqueda (`?paso=`), así
 * que los dos caben en la misma dirección sin pisarse.
 */
export function enlaceAlPaso(paso: PasoDeLaEmision): string {
  return `/configuracion?paso=${paso}#sii`
}

/** El id del bloque de cada paso en la pestaña SII. */
export function idDelPaso(paso: PasoDeLaEmision): string {
  return `emision-${paso}`
}

/** El paso que pide la dirección (`?paso=folios`). Cualquier otra cosa no es un paso. */
export function pasoDeLaDireccion(search: string): PasoDeLaEmision | null {
  const paso = new URLSearchParams(search).get('paso')
  return paso === 'encender' || (PASOS_DE_LA_EMISION as readonly string[]).includes(paso ?? '')
    ? (paso as PasoDeLaEmision)
    : null
}

/**
 * LOS MÓDULOS QUE QUEDAN ENCENDIDOS AL ENCENDER LA EMISIÓN.
 *
 * `PUT /configuracion/modulos` recibe el estado FINAL de todos, no un cambio:
 * mandar solo `fiscal` apagaría todo lo demás. Se parte de lo que ya está
 * encendido, se suma `fiscal` y lo que `fiscal` necesita.
 */
export function modulosAlEncenderLaEmision(categorias: CategoriaConModulos[]): string[] {
  const todos = categorias.flatMap((c) => c.modulos)
  const activos = new Set(todos.filter((m) => m.activo).map((m) => m.clave))
  const agregar = (clave: string) => {
    if (activos.has(clave)) return
    activos.add(clave)
    todos.find((m) => m.clave === clave)?.requiere.forEach(agregar)
  }
  agregar('fiscal')
  return [...activos]
}
