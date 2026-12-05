/**
 * ENCONTRAR LA HOJA EN LA FOTO Y DEJARLA DERECHA, COMO EL ESCÁNER DE NOTAS.
 *
 * Todo corre en el celular y sin librerías: la factura es una hoja clara sobre
 * algo más oscuro (el mesón, la caja, la mano), y con eso alcanza.
 *
 * 1. `buscarHoja`: en una imagen chica (unos 200 px), separa lo claro de lo
 *    oscuro con el umbral de Otsu, se queda con la mancha clara más grande y
 *    toma sus cuatro puntas.
 * 2. `enderezar`: con esas puntas, endereza la hoja a un rectángulo
 *    (homografía) en grises.
 * 3. `estirarContraste`: lleva el papel a blanco y la tinta a negro sin
 *    perder los grises. En la prueba con 84 facturas reales, el gris leyó
 *    mejor que el blanco y negro puro, que se comía dígitos.
 *
 * Son funciones puras sobre arreglos para poder probarlas sin cámara.
 */

export interface Punto {
  x: number
  y: number
}

/** Arriba izquierda, arriba derecha, abajo derecha, abajo izquierda. */
export type Esquinas = [Punto, Punto, Punto, Punto]

export interface Gris {
  ancho: number
  alto: number
  /** Un byte por pixel, 0 negro y 255 blanco. */
  datos: Uint8ClampedArray
}

export interface HojaEncontrada {
  esquinas: Esquinas
  /** Qué parte de la imagen ocupa la hoja, de 0 a 1. */
  ocupa: number
  /** Toca el borde de la imagen: puede haber quedado cortada. */
  tocaElBorde: boolean
  /**
   * Qué parte del cuadrilátero de las cuatro puntas llena la mancha, de 0 a 1.
   * Una hoja de verdad lo llena casi entero; una mancha con forma rara (la
   * hoja mezclada con el fondo claro) deja huecos.
   */
  relleno: number
}

/** RGBA del canvas a grises, con el peso de cada color que usa el ojo. */
export function aGrises(rgba: Uint8ClampedArray, ancho: number, alto: number): Gris {
  const datos = new Uint8ClampedArray(ancho * alto)
  for (let i = 0, j = 0; i < datos.length; i += 1, j += 4) {
    datos[i] = (rgba[j] * 299 + rgba[j + 1] * 587 + rgba[j + 2] * 114) / 1000
  }
  return { ancho, alto, datos }
}

/** El umbral que mejor separa dos grupos de grises (Otsu). */
export function umbralDeOtsu(datos: Uint8ClampedArray): number {
  const histograma = new Array<number>(256).fill(0)
  for (const v of datos) histograma[v] += 1
  const total = datos.length
  let sumaTotal = 0
  for (let i = 0; i < 256; i += 1) sumaTotal += i * histograma[i]
  let sumaFondo = 0
  let pesoFondo = 0
  let mejor = 0
  let umbral = 127
  for (let t = 0; t < 256; t += 1) {
    pesoFondo += histograma[t]
    if (pesoFondo === 0) continue
    const pesoFrente = total - pesoFondo
    if (pesoFrente === 0) break
    sumaFondo += t * histograma[t]
    const mediaFondo = sumaFondo / pesoFondo
    const mediaFrente = (sumaTotal - sumaFondo) / pesoFrente
    const entre = pesoFondo * pesoFrente * (mediaFondo - mediaFrente) ** 2
    if (entre > mejor) {
      mejor = entre
      umbral = t
    }
  }
  return umbral
}

/**
 * La mancha clara más grande y sus cuatro puntas. Las puntas salen de los
 * extremos de x+y y x−y, que aguanta la hoja girada y la foto en perspectiva.
 * Null si no hay nada que parezca una hoja (menos del 15% de la imagen).
 */
export function buscarHoja(gris: Gris): HojaEncontrada | null {
  const { ancho, alto, datos } = gris
  const umbral = umbralDeOtsu(datos)
  const visto = new Uint8Array(ancho * alto)
  const pila = new Int32Array(ancho * alto)
  let mejor: number[] | null = null
  let mejorTamano = 0

  for (let inicio = 0; inicio < datos.length; inicio += 1) {
    if (visto[inicio] || datos[inicio] <= umbral) continue
    const mancha: number[] = []
    let arriba = 0
    pila[arriba++] = inicio
    visto[inicio] = 1
    while (arriba > 0) {
      const p = pila[--arriba]
      mancha.push(p)
      const x = p % ancho
      const y = (p - x) / ancho
      const vecinos = [x > 0 ? p - 1 : -1, x < ancho - 1 ? p + 1 : -1, y > 0 ? p - ancho : -1, y < alto - 1 ? p + ancho : -1]
      for (const v of vecinos) {
        if (v >= 0 && !visto[v] && datos[v] > umbral) {
          visto[v] = 1
          pila[arriba++] = v
        }
      }
    }
    if (mancha.length > mejorTamano) {
      mejorTamano = mancha.length
      mejor = mancha
    }
  }

  if (mejor === null || mejorTamano < ancho * alto * 0.15) return null
  let tl = mejor[0]
  let br = mejor[0]
  let tr = mejor[0]
  let bl = mejor[0]
  let tocaElBorde = false
  const suma = (p: number) => (p % ancho) + Math.floor(p / ancho)
  const resta = (p: number) => (p % ancho) - Math.floor(p / ancho)
  for (const p of mejor) {
    if (suma(p) < suma(tl)) tl = p
    if (suma(p) > suma(br)) br = p
    if (resta(p) > resta(tr)) tr = p
    if (resta(p) < resta(bl)) bl = p
    const x = p % ancho
    const y = Math.floor(p / ancho)
    if (x === 0 || y === 0 || x === ancho - 1 || y === alto - 1) tocaElBorde = true
  }
  const punto = (p: number): Punto => ({ x: (p % ancho) + 0.5, y: Math.floor(p / ancho) + 0.5 })
  const esquinas: Esquinas = [punto(tl), punto(tr), punto(br), punto(bl)]
  const area = areaDe(esquinas)
  return {
    esquinas,
    ocupa: mejorTamano / (ancho * alto),
    tocaElBorde,
    relleno: area <= 0 ? 0 : Math.min(1, mejorTamano / area),
  }
}

/** Área del cuadrilátero (fórmula del cordón). */
function areaDe(esquinas: Esquinas): number {
  let suma = 0
  for (let i = 0; i < 4; i += 1) {
    const a = esquinas[i]
    const b = esquinas[(i + 1) % 4]
    suma += a.x * b.y - b.x * a.y
  }
  return Math.abs(suma) / 2
}

/**
 * SOLO SE RECORTA LO QUE ES CLARAMENTE UNA HOJA. Probado con 84 fotos reales:
 * cuando el papel toca el borde de la foto, las puntas caen donde no son y el
 * recorte puede comerse la columna de las cantidades. Entonces se recorta solo
 * si la hoja se ve entera, con margen, y llena su cuadrilátero; si no, va la
 * foto completa en grises, que fue lo que se probó.
 */
export function hojaConfiable(hoja: HojaEncontrada | null): hoja is HojaEncontrada {
  if (hoja === null || hoja.tocaElBorde || hoja.ocupa < 0.2 || hoja.relleno < 0.9) return false
  const { ancho, alto } = tamanoDeLaHoja(hoja.esquinas)
  const [tl, tr, br, bl] = hoja.esquinas
  const d = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y)
  // Bordes opuestos parecidos: una hoja en perspectiva, no un triángulo.
  const parejo = (a: number, b: number) => Math.min(a, b) / Math.max(a, b) >= 0.7
  return ancho > 0 && alto > 0 && parejo(d(tl, tr), d(bl, br)) && parejo(d(tl, bl), d(tr, br))
}

/**
 * CUÁNDO LA CÁMARA LA SACA SOLA. No es lo mismo que recortarla: de cerca, que
 * es como cualquiera saca la foto, la hoja toca el borde y no se recorta, pero
 * la foto sirve igual y va completa en grises. Medido el 10-11 con 67 fotos
 * reales: con la hoja de cerca solo 1 pasaba `hojaConfiable`, así que la
 * cámara no disparaba nunca y pedía alejarse.
 */
export function listaParaSacar(hoja: HojaEncontrada | null): boolean {
  return hoja !== null && hoja.ocupa >= 0.2
}

/** Qué tan nítida está: la varianza del laplaciano. Una foto movida da poco. */
export function nitidez(gris: Gris): number {
  const { ancho, alto, datos } = gris
  let suma = 0
  let sumaCuadrados = 0
  let n = 0
  for (let y = 1; y < alto - 1; y += 1) {
    for (let x = 1; x < ancho - 1; x += 1) {
      const i = y * ancho + x
      const l = 4 * datos[i] - datos[i - 1] - datos[i + 1] - datos[i - ancho] - datos[i + ancho]
      suma += l
      sumaCuadrados += l * l
      n += 1
    }
  }
  if (n === 0) return 0
  const media = suma / n
  return sumaCuadrados / n - media * media
}

/** Cuánto cambió entre dos cuadros chicos del mismo tamaño, de 0 a 255. */
export function cuantoSeMovio(antes: Gris, ahora: Gris): number {
  if (antes.datos.length !== ahora.datos.length || antes.datos.length === 0) return 255
  let suma = 0
  for (let i = 0; i < ahora.datos.length; i += 1) suma += Math.abs(ahora.datos[i] - antes.datos[i])
  return suma / ahora.datos.length
}

/** Lo claro que está el cuadro, de 0 a 255. */
export function brillo(gris: Gris): number {
  let suma = 0
  for (const v of gris.datos) suma += v
  return gris.datos.length === 0 ? 0 : suma / gris.datos.length
}

/** El tamaño de la hoja derecha: el lado más largo de cada par de bordes opuestos. */
export function tamanoDeLaHoja(esquinas: Esquinas): { ancho: number; alto: number } {
  const d = (a: Punto, b: Punto) => Math.hypot(a.x - b.x, a.y - b.y)
  const [tl, tr, br, bl] = esquinas
  return { ancho: Math.max(d(tl, tr), d(bl, br)), alto: Math.max(d(tl, bl), d(tr, br)) }
}

/**
 * La homografía que lleva el rectángulo de salida (0..ancho, 0..alto) a las
 * esquinas de la foto. Se resuelve el sistema de 8 ecuaciones de siempre.
 */
export function homografia(esquinas: Esquinas, ancho: number, alto: number): number[] {
  const destino: Punto[] = [
    { x: 0, y: 0 },
    { x: ancho, y: 0 },
    { x: ancho, y: alto },
    { x: 0, y: alto },
  ]
  const a: number[][] = []
  const b: number[] = []
  for (let i = 0; i < 4; i += 1) {
    const { x, y } = destino[i]
    const { x: u, y: v } = esquinas[i]
    a.push([x, y, 1, 0, 0, 0, -u * x, -u * y])
    b.push(u)
    a.push([0, 0, 0, x, y, 1, -v * x, -v * y])
    b.push(v)
  }
  return [...resolver(a, b), 1]
}

/** Gauss con pivote: ocho incógnitas, nada que justifique una librería. */
function resolver(a: number[][], b: number[]): number[] {
  const n = b.length
  const m = a.map((fila, i) => [...fila, b[i]])
  for (let c = 0; c < n; c += 1) {
    let pivote = c
    for (let f = c + 1; f < n; f += 1) if (Math.abs(m[f][c]) > Math.abs(m[pivote][c])) pivote = f
    ;[m[c], m[pivote]] = [m[pivote], m[c]]
    if (Math.abs(m[c][c]) < 1e-12) throw new Error('las esquinas no forman una hoja')
    for (let f = 0; f < n; f += 1) {
      if (f === c) continue
      const k = m[f][c] / m[c][c]
      for (let k2 = c; k2 <= n; k2 += 1) m[f][k2] -= k * m[c][k2]
    }
  }
  return m.map((fila, i) => fila[n] / fila[i])
}

/** La hoja derecha, en grises, del tamaño pedido. Muestreo bilineal. */
export function enderezar(fuente: Gris, esquinas: Esquinas, ancho: number, alto: number): Gris {
  const h = homografia(esquinas, ancho, alto)
  const datos = new Uint8ClampedArray(ancho * alto)
  const { ancho: fa, alto: fh, datos: fd } = fuente
  for (let y = 0; y < alto; y += 1) {
    for (let x = 0; x < ancho; x += 1) {
      const w = h[6] * x + h[7] * y + h[8]
      const u = (h[0] * x + h[1] * y + h[2]) / w
      const v = (h[3] * x + h[4] * y + h[5]) / w
      const x0 = Math.min(fa - 2, Math.max(0, Math.floor(u)))
      const y0 = Math.min(fh - 2, Math.max(0, Math.floor(v)))
      const dx = Math.min(1, Math.max(0, u - x0))
      const dy = Math.min(1, Math.max(0, v - y0))
      const i = y0 * fa + x0
      const arriba = fd[i] * (1 - dx) + fd[i + 1] * dx
      const abajo = fd[i + fa] * (1 - dx) + fd[i + fa + 1] * dx
      datos[y * ancho + x] = arriba * (1 - dy) + abajo * dy
    }
  }
  return { ancho, alto, datos }
}

/**
 * El papel a blanco y la tinta a negro, sin binarizar: se estira entre el 1%
 * más oscuro y el 6% más claro (el papel es casi toda la hoja).
 */
export function estirarContraste(gris: Gris): Gris {
  const histograma = new Array<number>(256).fill(0)
  for (const v of gris.datos) histograma[v] += 1
  const total = gris.datos.length
  const percentil = (p: number) => {
    let acumulado = 0
    for (let i = 0; i < 256; i += 1) {
      acumulado += histograma[i]
      if (acumulado >= total * p) return i
    }
    return 255
  }
  const negro = percentil(0.01)
  const blanco = Math.max(negro + 1, percentil(0.94))
  const datos = new Uint8ClampedArray(total)
  for (let i = 0; i < total; i += 1) datos[i] = ((gris.datos[i] - negro) * 255) / (blanco - negro)
  return { ancho: gris.ancho, alto: gris.alto, datos }
}

/** Escala las esquinas encontradas en la imagen chica a la grande. */
export function escalarEsquinas(esquinas: Esquinas, factor: number): Esquinas {
  return esquinas.map((p) => ({ x: p.x * factor, y: p.y * factor })) as Esquinas
}

/** Una franja horizontal de la hoja: para las dos mitades con traslape. */
export function franja(gris: Gris, desde: number, hasta: number): Gris {
  const y0 = Math.max(0, Math.round(gris.alto * desde))
  const y1 = Math.min(gris.alto, Math.round(gris.alto * hasta))
  return { ancho: gris.ancho, alto: y1 - y0, datos: gris.datos.slice(y0 * gris.ancho, y1 * gris.ancho) }
}

export interface RevisionDeLaFoto {
  hojaEntera: boolean
  nitida: boolean
  conLuz: boolean
}

/**
 * La nitidez se mide solo sobre la hoja y a 800 px. Antes se medía la foto
 * entera achicada a 200 px, donde la letra ya no se ve: una foto borrosa al
 * punto de no leerse daba lo mismo que una nítida.
 */
const LADO_PARA_LA_NITIDEZ = 800

/**
 * Por debajo de esto la letra no se lee. Medido el 10-11 con las fotos reales
 * a 800 px sobre la hoja: las nítidas dieron 1.210 o más; desenfocadas hasta
 * que todavía se leen (σ 1,5), 168 o más; desenfocadas hasta no leerse
 * (σ 2,5), 143 o menos.
 */
export const NITIDEZ_MINIMA = 150

/**
 * La nitidez de la hoja: el rectángulo que la encierra, tomado de la foto
 * grande y achicado a 800 px. Sin la hoja, la foto entera.
 */
export function nitidezDeLaHoja(grande: Gris, hoja: HojaEncontrada | null, factor: number): number {
  const xs = hoja === null ? [0, grande.ancho / factor] : hoja.esquinas.map((p) => p.x)
  const ys = hoja === null ? [0, grande.alto / factor] : hoja.esquinas.map((p) => p.y)
  const x0 = Math.max(0, Math.floor(Math.min(...xs) * factor))
  const y0 = Math.max(0, Math.floor(Math.min(...ys) * factor))
  const x1 = Math.min(grande.ancho, Math.ceil(Math.max(...xs) * factor))
  const y1 = Math.min(grande.alto, Math.ceil(Math.max(...ys) * factor))
  const paso = Math.max(1, Math.max(x1 - x0, y1 - y0) / LADO_PARA_LA_NITIDEZ)
  const ancho = Math.max(1, Math.floor((x1 - x0) / paso))
  const alto = Math.max(1, Math.floor((y1 - y0) / paso))
  const datos = new Uint8ClampedArray(ancho * alto)
  for (let y = 0; y < alto; y += 1) {
    const fila = Math.floor(y0 + y * paso) * grande.ancho
    for (let x = 0; x < ancho; x += 1) datos[y * ancho + x] = grande.datos[fila + Math.floor(x0 + x * paso)]
  }
  return nitidez({ ancho, alto, datos })
}

/**
 * Lo que el celular puede revisar antes de mandar, sin gastar nada. `grande`
 * es la foto de trabajo y `factor`, cuánto más grande es que `chica`.
 */
export function revisarLaFoto(hoja: HojaEncontrada | null, chica: Gris, grande: Gris, factor: number): RevisionDeLaFoto {
  const luz = brillo(chica)
  return {
    hojaEntera: hojaConfiable(hoja),
    nitida: nitidezDeLaHoja(grande, hoja, factor) >= NITIDEZ_MINIMA,
    conLuz: luz >= 60 && luz <= 245,
  }
}
