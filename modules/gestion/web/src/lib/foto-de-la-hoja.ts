import {
  aGrises,
  buscarHoja,
  enderezar,
  escalarEsquinas,
  estirarContraste,
  franja,
  hojaConfiable,
  revisarLaFoto,
  tamanoDeLaHoja,
  type Gris,
  type HojaEncontrada,
  type RevisionDeLaFoto,
} from './escaner-de-hoja'

/**
 * DE LA CÁMARA A LAS TRES IMÁGENES QUE SE MANDAN.
 *
 * - `entera`: la hoja en grises, con el lado largo a 1.568 px, que es lo más
 *   grande que la IA mira sin achicarla. Una más grande se paga igual y no se
 *   lee mejor.
 * - `arriba` y `abajo`: las dos mitades con una franja repetida al medio,
 *   también a 1.568 px. Solo se usan si la primera lectura no cuadra: con la
 *   letra más grande, el modelo barato rescató 5 de las 6 facturas difíciles.
 */

const LADO_PARA_LA_IA = 1568
/** Lo que se trabaja de la foto original: más no aporta y tarda. */
const LADO_DE_TRABAJO = 2400
const ANCHO_CHICO = 200

export interface FotoLista {
  entera: Blob
  arriba: Blob
  abajo: Blob
  /** Para mostrarla antes de mandar; quien la usa la revoca. */
  vistaPrevia: string
  revision: RevisionDeLaFoto
  /** Se recortó a la hoja; si no, va la foto completa en grises. */
  recortada: boolean
}

/** Un cuadro chico en grises de lo que se ve, para buscar la hoja a cada rato. */
export function cuadroChico(
  fuente: CanvasImageSource,
  ancho: number,
  alto: number,
  lienzo: HTMLCanvasElement,
): Gris {
  const escala = ANCHO_CHICO / Math.max(ancho, alto)
  const w = Math.max(1, Math.round(ancho * escala))
  const h = Math.max(1, Math.round(alto * escala))
  lienzo.width = w
  lienzo.height = h
  const ctx = lienzo.getContext('2d', { willReadFrequently: true })
  if (ctx === null) throw new Error('el navegador no deja dibujar')
  ctx.drawImage(fuente, 0, 0, w, h)
  return aGrises(ctx.getImageData(0, 0, w, h).data, w, h)
}

/** La foto lista para mandar, desde un cuadro del video o una imagen subida. */
export async function prepararFoto(fuente: CanvasImageSource, ancho: number, alto: number): Promise<FotoLista> {
  const chica = cuadroChico(fuente, ancho, alto, document.createElement('canvas'))
  const hoja = buscarHoja(chica)

  const escala = Math.min(1, LADO_DE_TRABAJO / Math.max(ancho, alto))
  const w = Math.round(ancho * escala)
  const h = Math.round(alto * escala)
  const lienzo = document.createElement('canvas')
  lienzo.width = w
  lienzo.height = h
  const ctx = lienzo.getContext('2d', { willReadFrequently: true })
  if (ctx === null) throw new Error('el navegador no deja dibujar')
  ctx.drawImage(fuente, 0, 0, w, h)
  const grande = aGrises(ctx.getImageData(0, 0, w, h).data, w, h)

  const recortada = hojaConfiable(hoja)
  const hojaDerecha = recortada ? enderezarHoja(grande, hoja, w / chica.ancho) : grande
  const lista = estirarContraste(hojaDerecha)

  const [entera, arriba, abajo] = await Promise.all([
    aJpeg(lista),
    aJpeg(franja(lista, 0, 0.55)),
    aJpeg(franja(lista, 0.45, 1)),
  ])
  return {
    entera,
    arriba,
    abajo,
    vistaPrevia: URL.createObjectURL(entera),
    revision: revisarLaFoto(hoja, chica, grande, w / chica.ancho),
    recortada,
  }
}

function enderezarHoja(grande: Gris, hoja: HojaEncontrada, factor: number): Gris {
  const esquinas = escalarEsquinas(hoja.esquinas, factor)
  const { ancho, alto } = tamanoDeLaHoja(esquinas)
  const escala = Math.min(1, LADO_DE_TRABAJO / Math.max(ancho, alto))
  return enderezar(grande, esquinas, Math.round(ancho * escala), Math.round(alto * escala))
}

/** Grises a JPEG, con el lado largo a lo que mira la IA. */
async function aJpeg(gris: Gris): Promise<Blob> {
  const base = document.createElement('canvas')
  base.width = gris.ancho
  base.height = gris.alto
  const ctx = base.getContext('2d')
  if (ctx === null) throw new Error('el navegador no deja dibujar')
  const imagen = ctx.createImageData(gris.ancho, gris.alto)
  for (let i = 0, j = 0; i < gris.datos.length; i += 1, j += 4) {
    const v = gris.datos[i]
    imagen.data[j] = v
    imagen.data[j + 1] = v
    imagen.data[j + 2] = v
    imagen.data[j + 3] = 255
  }
  ctx.putImageData(imagen, 0, 0)

  const escala = Math.min(1, LADO_PARA_LA_IA / Math.max(gris.ancho, gris.alto))
  const salida = document.createElement('canvas')
  salida.width = Math.round(gris.ancho * escala)
  salida.height = Math.round(gris.alto * escala)
  const sctx = salida.getContext('2d')
  if (sctx === null) throw new Error('el navegador no deja dibujar')
  sctx.imageSmoothingQuality = 'high'
  sctx.drawImage(base, 0, 0, salida.width, salida.height)
  return new Promise((resolver, rechazar) =>
    salida.toBlob((b) => (b === null ? rechazar(new Error('no se pudo armar la foto')) : resolver(b)), 'image/jpeg', 0.82),
  )
}

/** Una imagen elegida o sacada con la cámara del teléfono, lista para dibujar. */
export async function imagenDelArchivo(archivo: File): Promise<{ fuente: CanvasImageSource; ancho: number; alto: number }> {
  // `createImageBitmap` respeta la orientación de la foto del teléfono.
  const bitmap = await createImageBitmap(archivo, { imageOrientation: 'from-image' })
  return { fuente: bitmap, ancho: bitmap.width, alto: bitmap.height }
}
