/**
 * LOS VIDEOS DE LA VITRINA (24-11-2026): el sistema andando, en clips cortos
 * sin sonido que se repiten solos, para que la página se entienda mirando en
 * vez de leyendo. Danilo pidió la portada "con videos para que sea fácil de
 * leer".
 *
 * Son grabaciones del sistema de verdad, del mismo minimarket de prueba que
 * sale en las fotos (`scripts/vitrina/sembrar.js`), hechas con
 * `scripts/vitrina/grabar.js`. Nada actuado ni dibujado: si el sistema cambia,
 * se vuelven a grabar.
 *
 * Cada uno va en WebM (VP9, más liviano) y en MP4 (H.264, para Safari viejo),
 * con su póster: la imagen que se ve antes de que cargue, cuando la persona
 * pidió menos movimiento y en el HTML prerenderizado.
 */

export type CodigoDeVideo = 'vender-con-boleta' | 'stock-y-compras' | 'fiado' | 'cierre-de-caja'

export interface VideoDeLaVitrina {
  webm: string
  mp4: string
  poster: string
  ancho: number
  alto: number
  /** Lo que se ve, para quien no lo ve: va de `aria-label`. */
  descripcion: string
}

export const VIDEOS: Record<CodigoDeVideo, VideoDeLaVitrina> = {
  'vender-con-boleta': {
    webm: '/vitrina/videos/vender-con-boleta.webm',
    mp4: '/vitrina/videos/vender-con-boleta.mp4',
    poster: '/vitrina/videos/vender-con-boleta.webp',
    ancho: 1280,
    alto: 800,
    descripcion: 'Una venta en el mostrador: se agregan productos a la cuenta, se cobra y sale la boleta electrónica',
  },
  'stock-y-compras': {
    webm: '/vitrina/videos/stock-y-compras.webm',
    mp4: '/vitrina/videos/stock-y-compras.mp4',
    poster: '/vitrina/videos/stock-y-compras.webp',
    ancho: 1280,
    alto: 800,
    descripcion: 'El stock: los productos bajo su mínimo y una factura de proveedor que sube el stock',
  },
  fiado: {
    webm: '/vitrina/videos/fiado.webm',
    mp4: '/vitrina/videos/fiado.mp4',
    poster: '/vitrina/videos/fiado.webp',
    ancho: 1280,
    alto: 800,
    descripcion: 'El fiado: la cuenta de un cliente con lo que debe y su tope, y un abono que baja la deuda',
  },
  'cierre-de-caja': {
    webm: '/vitrina/videos/cierre-de-caja.webm',
    mp4: '/vitrina/videos/cierre-de-caja.mp4',
    poster: '/vitrina/videos/cierre-de-caja.webp',
    ancho: 1280,
    alto: 800,
    descripcion: 'El cierre del turno: lo que debería haber en el cajón, lo contado y la diferencia',
  },
}
