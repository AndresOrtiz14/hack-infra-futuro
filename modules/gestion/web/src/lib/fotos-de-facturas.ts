import qrcode from 'qrcode-generator'
import type { FotoDeFactura } from '../api/proveedores'
import type { RenglonLeido } from '../api/proveedores'

/** La dirección que abre el QR: la página del celular de este mismo sitio. */
export function direccionDelQr(origen: string, llave: string): string {
  return `${origen.replace(/\/+$/, '')}/foto/${llave}`
}

/** Los cuadritos del QR, para dibujarlos sin meter HTML ajeno en la página. */
export function cuadritosDelQr(texto: string): boolean[][] {
  const qr = qrcode(0, 'M')
  qr.addData(texto)
  qr.make()
  const n = qr.getModuleCount()
  return Array.from({ length: n }, (_, fila) => Array.from({ length: n }, (_, col) => qr.isDark(fila, col)))
}

/** Lo que dice la fila de la bandeja, y con qué color. */
export function estadoDeLaFoto(foto: FotoDeFactura): { texto: string; tono: 'gray' | 'green' | 'amber' | 'red' } {
  switch (foto.estado) {
    case 'leyendo':
      return { texto: 'Leyendo', tono: 'gray' }
    case 'lista':
      return { texto: 'Lista para revisar', tono: 'green' }
    case 'otra_foto':
      return { texto: 'Saca otra', tono: 'red' }
    default:
      return { texto: 'No se pudo leer', tono: 'amber' }
  }
}

/** El nombre de la fila: el proveedor si ya se leyó, si no lo que está pasando. */
export function nombreDeLaFoto(foto: FotoDeFactura): string {
  if (foto.razonSocialEmisor) return foto.razonSocialEmisor
  if (foto.estado === 'leyendo') return 'Leyendo la foto'
  return 'Factura por foto'
}

/**
 * EL RENGLÓN QUE HAY QUE MIRAR: el que no se reconoció, o el que se propuso
 * por parecido o por un SKU que no calza con el nombre. Lo reconocido por
 * código de barras, por tu SKU o porque se recuerda de ese proveedor va
 * plegado: con la foto, mirar solo lo dudoso es lo que ahorra tiempo.
 */
export function hayQueMirar(renglon: RenglonLeido): boolean {
  const por = renglon.propuesta?.por
  return por === undefined || por === 'parecido' || por === 'sku_a_revisar'
}

/**
 * LO QUE SE AVISA AL LLEGAR ALGO A LA BANDEJA, comparando con lo que se vio la
 * vez anterior: una foto nueva y una que terminó de leerse. Así quien está en
 * el computador se entera sin mirar la bandeja.
 */
export function avisosDeLaBandeja(
  antes: ReadonlyMap<string, FotoDeFactura['estado']>,
  ahora: FotoDeFactura[],
): string[] {
  const avisos: string[] = []
  for (const f of ahora) {
    const estabaAntes = antes.get(f.id)
    if (estabaAntes === f.estado) continue
    if (f.estado === 'leyendo' && estabaAntes === undefined) avisos.push('Llegó una factura por foto. La estamos leyendo.')
    else if (f.estado === 'lista') avisos.push(`${nombreDeLaFoto(f)}: lista para revisar.`)
    else if (f.estado === 'otra_foto' || f.estado === 'no_se_pudo') {
      const cual = f.razonSocialEmisor ? `la factura de ${f.razonSocialEmisor}` : 'una factura por foto'
      avisos.push(f.estado === 'otra_foto' ? `Hay que sacarle otra foto a ${cual}.` : `No se pudo leer ${cual}.`)
    }
  }
  return avisos
}
