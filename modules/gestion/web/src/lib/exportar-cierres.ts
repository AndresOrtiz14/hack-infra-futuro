/**
 * EL CSV DEL HISTORIAL DE CIERRES (C5-RF4): lo que el contador pide a fin de
 * mes. Una fila por cierre y, por medio, tres columnas (esperado, declarado,
 * descuadre), más "sin voucher" y los retiros sumados. Separado de la
 * pantalla para poder probarlo.
 */
import type { CierreDelHistorial } from '../api/caja'
import type { Columna } from './exportar'
import { fechaHora } from './format'

const MEDIOS = ['efectivo', 'tarjeta', 'transferencia', 'cheque'] as const
const ETIQUETA: Record<(typeof MEDIOS)[number], string> = {
  efectivo: 'Efectivo',
  tarjeta: 'Tarjeta',
  transferencia: 'Transferencia',
  cheque: 'Cheque',
}

function linea(c: CierreDelHistorial, medio: (typeof MEDIOS)[number]) {
  const l = c.lineas.find((x) => x.medio === medio)
  if (l) return l
  // Los cierres anteriores a C2 no tienen líneas: el efectivo sale del resumen plano.
  if (medio === 'efectivo' && c.resumen) {
    const esperado = c.resumen.saldoInicial + c.resumen.cobros - c.resumen.egresos
    return { medio, esperado, declarado: c.resumen.saldoFinal, descuadre: c.resumen.descuadre }
  }
  return null
}

export function columnasDelHistorialDeCierres(): Columna<CierreDelHistorial>[] {
  const columnas: Columna<CierreDelHistorial>[] = [
    { encabezado: 'Abierto', valor: (c) => fechaHora(c.fecha) },
    { encabezado: 'Cerrado', valor: (c) => (c.cerradoEn ? fechaHora(c.cerradoEn) : '') },
    { encabezado: 'Estado', valor: (c) => (c.estado === 'reemplazado' ? 'reemplazado' : c.estado) },
    { encabezado: 'Abrió', valor: (c) => c.abrioPor ?? '' },
    { encabezado: 'Cerró', valor: (c) => c.cerroPor ?? '' },
    { encabezado: 'Al abrir', valor: (c) => c.saldoAlAbrir ?? '' },
    { encabezado: 'Ventas del turno', valor: (c) => c.resumen?.ventasDelDia ?? '' },
  ]
  for (const medio of MEDIOS) {
    columnas.push(
      { encabezado: `${ETIQUETA[medio]} esperado`, valor: (c) => linea(c, medio)?.esperado ?? '' },
      { encabezado: `${ETIQUETA[medio]} declarado`, valor: (c) => linea(c, medio)?.declarado ?? '' },
      { encabezado: `${ETIQUETA[medio]} descuadre`, valor: (c) => linea(c, medio)?.descuadre ?? '' },
    )
  }
  columnas.push(
    { encabezado: 'Sin voucher', valor: (c) => (c.sinVoucher ? 'sí' : 'no') },
    { encabezado: 'Plata sacada', valor: (c) => c.retirosTotal },
    { encabezado: 'Motivo de reapertura', valor: (c) => c.motivoReapertura ?? '' },
  )
  return columnas
}
