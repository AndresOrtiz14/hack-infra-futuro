/**
 * LA FOTO DEL VOUCHER SE ACHICA EN EL CELULAR ANTES DE SUBIRLA (C3-RF1).
 *
 * Una foto de celular pesa 3 a 5 MB; el voucher es un papel de 8 cm con
 * números grandes, y a 1.200 px de ancho en JPEG 0,8 se lee perfecto y queda
 * en ~200 KB, que es lo que el servidor guarda (tope 500 KB). Se respeta la
 * orientación EXIF (`imageOrientation: 'from-image'`), o el voucher sale
 * girado en el detalle.
 */
export const ANCHO_MAXIMO = 1200
export const CALIDAD_JPEG = 0.8
export const PESO_MAXIMO = 500 * 1024

async function decodificar(archivo: Blob): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') {
    try {
      return await createImageBitmap(archivo, { imageOrientation: 'from-image' })
    } catch {
      // Navegador viejo sin la opción: sigue por el camino del <img>.
    }
  }
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(archivo)
    const img = new Image()
    img.onload = () => {
      URL.revokeObjectURL(url)
      resolve(img)
    }
    img.onerror = () => {
      URL.revokeObjectURL(url)
      reject(new Error('No se pudo leer la foto'))
    }
    img.src = url
  })
}

/** Devuelve un JPEG de a lo más 1.200 px de ancho. Si sigue pesando de más, baja la calidad. */
export async function comprimirFotoDeVoucher(archivo: Blob): Promise<Blob> {
  const imagen = await decodificar(archivo)
  const ancho = 'width' in imagen ? imagen.width : 0
  const alto = 'height' in imagen ? imagen.height : 0
  const escala = Math.min(1, ANCHO_MAXIMO / Math.max(1, ancho))
  const lienzo = document.createElement('canvas')
  lienzo.width = Math.max(1, Math.round(ancho * escala))
  lienzo.height = Math.max(1, Math.round(alto * escala))
  const ctx = lienzo.getContext('2d')
  if (!ctx) throw new Error('No se pudo procesar la foto')
  ctx.drawImage(imagen as CanvasImageSource, 0, 0, lienzo.width, lienzo.height)

  let calidad = CALIDAD_JPEG
  let salida = await aJpeg(lienzo, calidad)
  while (salida.size > PESO_MAXIMO && calidad > 0.4) {
    calidad -= 0.1
    salida = await aJpeg(lienzo, calidad)
  }
  return salida
}

function aJpeg(lienzo: HTMLCanvasElement, calidad: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    lienzo.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo comprimir la foto'))), 'image/jpeg', calidad)
  })
}
