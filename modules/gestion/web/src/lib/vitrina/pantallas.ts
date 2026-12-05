import type { CodigoDePantalla } from './tipos'

/**
 * LAS PANTALLAS YA FOTOGRAFIADAS, con su tamaño real y lo que muestran. Las de
 * HiGestio las saca `scripts/vitrina/fotografiar.js`; las del restaurant, su
 * propio sistema. Una página de contenido las nombra por su código y no por el
 * archivo, para que una foto nueva se cambie en un solo lugar.
 *
 * `marco` dice cómo se muestra: dentro de la ventana del computador o del
 * celular.
 */
export interface PantallaDeLaVitrina {
  src: string
  ancho: number
  alto: number
  alt: string
  marco: 'computador' | 'celular'
}

export const PANTALLAS: Record<CodigoDePantalla, PantallaDeLaVitrina> = {
  mostrador: {
    src: '/vitrina/mostrador.webp',
    ancho: 2560,
    alto: 1664,
    alt: 'La pantalla de venta: lo más vendido a un toque, marraqueta y huevos en la cuenta y el botón Cobrar con boleta',
    marco: 'computador',
  },
  'mostrador-cuenta': {
    src: '/vitrina/mostrador-cuenta.webp',
    ancho: 808,
    alto: 1446,
    alt: 'La cuenta de la venta en el celular, con los productos y el total',
    marco: 'celular',
  },
  ventas: {
    src: '/vitrina/modulo-ventas.webp',
    ancho: 2048,
    alto: 1280,
    alt: 'Mis ventas: lo vendido hoy, cuántos documentos van y cada boleta con su estado, aceptada en el SII',
    marco: 'computador',
  },
  stock: {
    src: '/vitrina/modulo-stock.webp',
    ancho: 2048,
    alto: 1280,
    alt: 'El stock: la plata en el estante, dos productos para reponer y la marraqueta con 3 de un mínimo de 10',
    marco: 'computador',
  },
  caja: {
    src: '/vitrina/modulo-caja.webp',
    ancho: 2048,
    alto: 1280,
    alt: 'La caja del día: lo que debería haber en el cajón, las ventas en efectivo y las de la máquina de tarjetas',
    marco: 'computador',
  },
  fiado: {
    src: '/vitrina/modulo-fiado.webp',
    ancho: 2048,
    alto: 1280,
    alt: 'El fiado: el total por cobrar y cuatro clientes con lo que deben y su tope',
    marco: 'computador',
  },
  compras: {
    src: '/vitrina/modulo-compras.webp',
    ancho: 2048,
    alto: 1280,
    alt: 'Las compras: lo que falta pagar y dos facturas de proveedor pendientes, con su neto, IVA y total',
    marco: 'computador',
  },
  reportes: {
    src: '/vitrina/modulo-reportes.webp',
    ancho: 2048,
    alto: 1280,
    alt: 'Los reportes: lo vendido en el mes y lo más vendido, con la cantidad, el total y el margen de cada producto',
    marco: 'computador',
  },
  'caja-instalada': {
    src: '/vitrina/caja-instalada.webp',
    ancho: 1600,
    alto: 900,
    alt: 'La caja instalada en el computador, abierta directo en la pantalla de venta',
    marco: 'computador',
  },
  'restaurant-salon': {
    src: '/vitrina/restaurant-salon.webp',
    ancho: 1200,
    alto: 735,
    alt: 'El plano del local con cada mesa, quién la atiende y cuánto lleva',
    marco: 'computador',
  },
  'restaurant-pedido': {
    src: '/vitrina/restaurant-pedido.webp',
    ancho: 1280,
    alto: 800,
    alt: 'La carta para tomar el pedido de la mesa',
    marco: 'computador',
  },
  'restaurant-caja': {
    src: '/vitrina/restaurant-caja.webp',
    ancho: 1280,
    alto: 715,
    alt: 'La caja del turno con cada movimiento',
    marco: 'computador',
  },
  'restaurant-cierre': {
    src: '/vitrina/restaurant-cierre.webp',
    ancho: 1200,
    alto: 735,
    alt: 'El cierre del día con la propina por garzón',
    marco: 'computador',
  },
  'restaurant-cobro-celular': {
    src: '/vitrina/restaurant-cobro-celular.webp',
    ancho: 720,
    alto: 1130,
    alt: 'El pedido y el cobro en el celular del garzón',
    marco: 'celular',
  },
}
