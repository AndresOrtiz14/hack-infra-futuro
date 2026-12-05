/**
 * LOS ICONOS DEL MENÚ.
 *
 * Escritos a mano y no traídos de una librería: son veintitantos, se usan en un
 * solo lugar y una dependencia entera para eso pesa más que el archivo. Todos
 * comparten la misma caja (24), el mismo trazo (1,5) y `currentColor`, así el
 * ítem del menú decide el color y el icono lo obedece.
 *
 * El icono acompaña al texto, no lo reemplaza: en el menú abierto siempre hay
 * palabra al lado. Solo en el modo colapsado el icono queda solo, y ahí cada
 * uno lleva su nombre en el `title` para que el que no lo reconoce lo lea.
 */
import type { ReactElement } from 'react'

export type NombreIcono =
  | 'resumen'
  | 'vender'
  | 'documento'
  | 'producto'
  | 'cliente'
  | 'stock'
  | 'caja'
  | 'gasto'
  | 'nota'
  | 'fiado'
  | 'guia'
  | 'reporte'
  | 'compra'
  | 'proveedor'
  | 'promocion'
  | 'recarga'
  | 'precio'
  | 'produccion'
  | 'encargo'
  | 'pedido'
  | 'ruta'
  | 'usuarios'
  | 'ayuda'
  | 'config'
  | 'clave'
  | 'salir'
  | 'panel'
  | 'campana'
  | 'ojo'
  | 'ojoTachado'
  | 'letra'
  | 'luna'
  | 'descargar'
  | 'alerta'
  | 'vencimiento'
  | 'merma'
  | 'carta'
  | 'receta'
  | 'bitacora'

const TRAZOS: Record<NombreIcono, ReactElement> = {
  resumen: (
    <>
      <rect x="3" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="3" width="7.5" height="7.5" rx="1.5" />
      <rect x="3" y="13.5" width="7.5" height="7.5" rx="1.5" />
      <rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1.5" />
    </>
  ),
  vender: (
    <>
      <path d="M5.5 8h13l-1.1 11.2a1.8 1.8 0 0 1-1.8 1.6H8.4a1.8 1.8 0 0 1-1.8-1.6L5.5 8Z" />
      <path d="M9 8V6.2a3 3 0 0 1 6 0V8" />
    </>
  ),
  documento: (
    <>
      <path d="M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M9 13.5h6M9 17h4" />
    </>
  ),
  producto: (
    <>
      <path d="m21 8.2-9 4.3-9-4.3L12 4l9 4.2Z" />
      <path d="M3 8.2v7.6L12 20l9-4.2V8.2" />
      <path d="M12 12.5V20" />
    </>
  ),
  cliente: (
    <>
      <circle cx="12" cy="8.2" r="3.4" />
      <path d="M5.5 19.8a6.5 6.5 0 0 1 13 0" />
    </>
  ),
  stock: (
    <>
      <path d="m3 7.5 9-4.3 9 4.3-9 4.3-9-4.3Z" />
      <path d="m3 12 9 4.3L21 12" />
      <path d="m3 16.4 9 4.3 9-4.3" />
    </>
  ),
  caja: (
    <>
      <rect x="3" y="6" width="18" height="13" rx="2.5" />
      <path d="M3 10.5h18" />
      <path d="M15.5 15h2.5" />
    </>
  ),
  gasto: (
    <>
      <path d="M12 4v10" />
      <path d="m8.4 10.6 3.6 3.6 3.6-3.6" />
      <path d="M5 19.5h14" />
    </>
  ),
  nota: (
    <>
      <path d="M14 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8l-5-5Z" />
      <path d="M14 3v5h5" />
      <path d="M9 14.5h6" />
    </>
  ),
  fiado: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.2V12l3 2" />
    </>
  ),
  guia: (
    <>
      <path d="M3 7.5h10.5v8.5H3z" />
      <path d="M13.5 10.5H17l3.5 3.5v2h-7z" />
      <circle cx="7" cy="18" r="1.8" />
      <circle cx="17" cy="18" r="1.8" />
    </>
  ),
  reporte: (
    <>
      <path d="M5 20.5V12" />
      <path d="M12 20.5V4.5" />
      <path d="M19 20.5v-6" />
    </>
  ),
  compra: (
    <>
      <path d="M3 4.5h2l2.2 10.6a1.6 1.6 0 0 0 1.6 1.3h7.4a1.6 1.6 0 0 0 1.6-1.3L19.5 8H6" />
      <circle cx="9.5" cy="20" r="1.3" />
      <circle cx="16.5" cy="20" r="1.3" />
    </>
  ),
  proveedor: (
    <>
      <rect x="3.5" y="4" width="11" height="16.5" rx="1.5" />
      <path d="M14.5 10.5H20a.5.5 0 0 1 .5.5v9.5h-6" />
      <path d="M7 8h2M7 12h2M7 16h2" />
    </>
  ),
  promocion: (
    <>
      <path d="M4 11.6V5.5A1.5 1.5 0 0 1 5.5 4h6.1L20 12.4 12.4 20 4 11.6Z" />
      <circle cx="8.4" cy="8.4" r="1.3" />
    </>
  ),
  recarga: (
    <>
      <rect x="7" y="3" width="10" height="18" rx="2.5" />
      <path d="M10.5 17.5h3" />
    </>
  ),
  precio: (
    <>
      <path d="M12 3.5v17" />
      <path d="M16 8.2A3.2 3.2 0 0 0 12.8 5h-1.6a3.2 3.2 0 0 0 0 6.4h1.6a3.2 3.2 0 0 1 0 6.4h-1.6A3.2 3.2 0 0 1 8 14.6" />
    </>
  ),
  produccion: (
    <>
      <rect x="3" y="4" width="18" height="16" rx="2.5" />
      <path d="M3 9h18" />
      <path d="M6.8 6.5h.01M9.8 6.5h.01" />
      <path d="M8 14.5h8" />
    </>
  ),
  encargo: (
    <>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
      <path d="M3.5 10h17" />
      <path d="M8 3.2v3.6M16 3.2v3.6" />
      <path d="m9.5 15 2 2 3.5-3.6" />
    </>
  ),
  pedido: (
    <>
      <rect x="5" y="5" width="14" height="16" rx="2.5" />
      <path d="M9.5 3.5h5v3h-5z" />
      <path d="M9 11.5h6M9 15.5h4" />
    </>
  ),
  ruta: (
    <>
      <path d="M12 21s7-5.6 7-11.2A7 7 0 0 0 5 9.8C5 15.4 12 21 12 21Z" />
      <circle cx="12" cy="9.8" r="2.5" />
    </>
  ),
  usuarios: (
    <>
      <circle cx="9.2" cy="8.2" r="3.2" />
      <path d="M3.5 19.5a5.7 5.7 0 0 1 11.4 0" />
      <path d="M16 5.4a3.2 3.2 0 0 1 0 5.9" />
      <path d="M20.5 19.5a5.7 5.7 0 0 0-2.6-4.4" />
    </>
  ),
  // Un signo de pregunta en un círculo: la ayuda, se lea donde se lea.
  ayuda: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M9.7 9.6a2.4 2.4 0 0 1 4.6 1c0 1.6-2.3 2-2.3 3.6" />
      <path d="M12 17.2h.01" />
    </>
  ),
  config: (
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M12 3v2.4M12 18.6V21M21 12h-2.4M5.4 12H3M18.4 5.6l-1.7 1.7M7.3 16.7l-1.7 1.7M18.4 18.4l-1.7-1.7M7.3 7.3 5.6 5.6" />
    </>
  ),
  clave: (
    <>
      <circle cx="8" cy="12" r="3.6" />
      <path d="M11.6 12H21" />
      <path d="M18 12v3M15 12v2.4" />
    </>
  ),
  salir: (
    <>
      <path d="M14 4.5H7.5A2.5 2.5 0 0 0 5 7v10a2.5 2.5 0 0 0 2.5 2.5H14" />
      <path d="m17.5 15 3-3-3-3" />
      <path d="M20.5 12h-9" />
    </>
  ),
  panel: (
    <>
      <rect x="3.5" y="4.5" width="17" height="15" rx="2.5" />
      <path d="M10 4.5v15" />
    </>
  ),
  campana: (
    <>
      <path d="M18 9a6 6 0 1 0-12 0c0 4.4-1.5 5.7-1.5 5.7h15S18 13.4 18 9Z" />
      <path d="M13.7 18.5a2 2 0 0 1-3.4 0" />
    </>
  ),
  ojo: (
    <>
      <path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  // Una A grande y una chica: el tamaño de la letra.
  letra: (
    <>
      <path d="M3 19 8.5 5l5.5 14M4.6 15h7.8" />
      <path d="M15 19l3-8 3 8M15.9 16.6h4.2" />
    </>
  ),
  // Una luna en cuarto: el modo oscuro.
  luna: <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5Z" />,
  // Una flecha que baja a una bandeja: bajar el programa de la caja.
  descargar: (
    <>
      <path d="M12 4v11" />
      <path d="m7.5 10.5 4.5 4.5 4.5-4.5" />
      <path d="M5 19.5h14" />
    </>
  ),
  // Un triángulo con el signo de exclamación: las alertas del Resumen.
  alerta: (
    <>
      <path d="M10.3 4.2 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.2a2 2 0 0 0-3.4 0Z" />
      <path d="M12 9.5v4.5" />
      <path d="M12 17.2v.1" />
    </>
  ),
  ojoTachado: (
    <>
      <path d="M9.9 5.8A9.4 9.4 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3 3.8" />
      <path d="M6.5 7.7A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.4 0 2.7-.35 3.8-.9" />
      <path d="m4 4 16 16" />
    </>
  ),
  // Un reloj: lo que se vence es una cuestión de tiempo.
  vencimiento: (
    <>
      <circle cx="12" cy="12.5" r="7.5" />
      <path d="M12 8.5v4l2.5 1.7" />
      <path d="M9 3h6" />
    </>
  ),
  // Un tacho: lo que se perdió y hay que tirar.
  merma: (
    <>
      <path d="M4.5 7h15" />
      <path d="M9.5 7V5.2A1.2 1.2 0 0 1 10.7 4h2.6a1.2 1.2 0 0 1 1.2 1.2V7" />
      <path d="M6.5 7l.8 12a1.8 1.8 0 0 0 1.8 1.7h5.8a1.8 1.8 0 0 0 1.8-1.7L17.5 7" />
      <path d="M10.5 11v6M13.5 11v6" />
    </>
  ),
  // Un libro abierto: el tutorial, o cualquier cosa que se lee.
  carta: (
    <>
      <path d="M12 6.5C10.5 5.2 8.5 4.7 5 4.7v12.6c3.5 0 5.5.5 7 1.8 1.5-1.3 3.5-1.8 7-1.8V4.7c-3.5 0-5.5.5-7 1.8Z" />
      <path d="M12 6.5v12.6" />
    </>
  ),
  // Un cuaderno con renglones y un reloj: lo que pasó y a qué hora.
  bitacora: (
    <>
      <path d="M6.5 3.5h9A1.5 1.5 0 0 1 17 5v5" />
      <path d="M5 5v14a1.5 1.5 0 0 0 1.5 1.5H11" />
      <path d="M8.5 8h5M8.5 11.5h3" />
      <circle cx="16.5" cy="16.5" r="4" />
      <path d="M16.5 14.5v2l1.3 1" />
    </>
  ),
  // Una hoja con renglones y una olla: qué lleva el producto.
  receta: (
    <>
      <path d="M13.5 3H7.5A2.5 2.5 0 0 0 5 5.5v13A2.5 2.5 0 0 0 7.5 21h9a2.5 2.5 0 0 0 2.5-2.5V8.5L13.5 3Z" />
      <path d="M8.5 11h7M8.5 14.5h7M8.5 18h4" />
    </>
  ),
}

export function Icono({ nombre, className = '' }: { nombre: NombreIcono; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
      className={`h-[18px] w-[18px] shrink-0 ${className}`}
    >
      {TRAZOS[nombre]}
    </svg>
  )
}
