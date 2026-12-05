import type { CajaAbierta } from '../api/caja'
import type { Deudores } from '../api/fiado'
import type { LotePorVencer, Stock } from '../api/inventario'
import type { PreparacionFiscal } from '../api/preparacion-fiscal'
import { mismoDiaDelNegocio } from './dia-del-negocio'
import { clp } from './format'

/**
 * LAS ALERTAS DEL RESUMEN: lo que hay que atender hoy, mirado en los datos.
 *
 * Cada alerta sale de una condición real del negocio (el stock, la caja, los
 * folios, el fiado) y lleva a la pantalla donde se arregla. Si no se cumple,
 * no aparece: un aviso que no corresponde enseña a no leer los avisos.
 *
 * `urgente` es lo que ya está pasando y cuesta plata o una boleta (se acabó un
 * producto, la caja quedó abierta de otro día, no quedan folios). `atencion` es
 * lo que va a pasar si nadie hace nada (falta reponer, vence pronto, el fiado
 * pasó su tope). Las urgentes van primero.
 *
 * Cada dato llega solo si la persona lo puede ver: lo que llega en `null` es
 * "no se sabe" y no genera alerta (ni la contraria).
 */

export type NivelDeAlerta = 'urgente' | 'atencion'

export interface Alerta {
  /** Estable entre recargas: el carrusel lo usa para no saltar de alerta cuando llegan datos nuevos. */
  id: string
  nivel: NivelDeAlerta
  titulo: string
  detalle: string
  accion: { texto: string; a: string }
}

/** Lo justo de una venta para medir a qué ritmo se van los folios de boleta. */
export interface VentaParaElRitmo {
  tipoDocumento: string
  fecha: string
  estado?: string
}

export interface DatosParaLasAlertas {
  ahora: Date
  /** La hora en que termina el día del negocio (ver `lib/dia-del-negocio`). */
  finDelDia?: string | null
  stocks?: Stock[] | null
  /** Para poner nombre a los productos de `stocks`. */
  nombres?: Map<string, string> | null
  porVencer?: LotePorVencer[] | null
  cajaAbierta?: CajaAbierta | null
  emiteConSii?: boolean
  preparacion?: PreparacionFiscal | null
  ventas?: VentaParaElRitmo[] | null
  deudores?: Deudores | null
  /** El tope de fiado de cada cliente, y su nombre. */
  clientes?: { id: string; nombre: string; topeFiado?: number | null }[] | null
}

/** Con cuántos días de folios por delante ya conviene pedir más. */
export const DIAS_DE_FOLIOS_PARA_AVISAR = 5
/** Sin ventas para medir el ritmo, desde cuántos folios se avisa igual. */
export const FOLIOS_PARA_AVISAR_SIN_RITMO = 20
/** Desde cuántos días sin pagar un fiado ya es para preocuparse. */
export const DIAS_DE_FIADO_PARA_AVISAR = 30
/** Cuántos días antes se avisa que algo vence. El Resumen pide 7; acá se avisa lo inminente. */
export const DIAS_PARA_VENCER_EN_ALERTA = 3

const CODIGO_BOLETA = '39'
const VER_REPONER = '/inventario?ver=para-reponer'

/** "Marraqueta, Leche y Huevos" / "Marraqueta, Leche, Huevos y 2 más". */
export function enumerar(nombres: string[], hasta = 3): string {
  if (nombres.length <= 1) return nombres[0] ?? ''
  if (nombres.length <= hasta) return `${nombres.slice(0, -1).join(', ')} y ${nombres.at(-1)}`
  return `${nombres.slice(0, hasta).join(', ')} y ${nombres.length - hasta} más`
}

const plural = (n: number, uno: string, varios: string) => (n === 1 ? uno : varios)

function alertasDeStock(d: DatosParaLasAlertas): Alerta[] {
  if (!d.stocks) return []
  const nombre = (id: string) => d.nombres?.get(id) ?? 'Un producto'
  const alertas: Alerta[] = []
  // Se acabó: solo lo que tiene mínimo, es decir, lo que el negocio dijo que no puede faltar.
  // Un producto en cero y sin mínimo es uno que se dejó de traer, y avisarlo todos los días es ruido.
  const agotados = d.stocks.filter((s) => s.cantidad === 0 && s.stockMinimo > 0)
  if (agotados.length > 0) {
    const nombres = agotados.map((s) => nombre(s.productoId))
    alertas.push({
      id: 'stock-agotado',
      nivel: 'urgente',
      titulo: agotados.length === 1 ? `Se acabó ${nombres[0]}` : `Se acabaron ${agotados.length} productos`,
      detalle: `${agotados.length === 1 ? 'No queda en el estante' : `No quedan: ${enumerar(nombres)}`}. Repón antes de que te lo pidan.`,
      accion: { texto: 'Ver qué reponer', a: VER_REPONER },
    })
  }
  const bajos = d.stocks.filter((s) => s.cantidad > 0 && s.stockMinimo > 0 && s.cantidad <= s.stockMinimo)
  if (bajos.length > 0) {
    // Primero lo más corto: lo que está más lejos de su mínimo.
    const orden = [...bajos].sort((a, b) => a.cantidad / a.stockMinimo - b.cantidad / b.stockMinimo)
    const detalle = orden
      .slice(0, 2)
      .map((s) => `${nombre(s.productoId)}: quedan ${s.cantidad} de un mínimo de ${s.stockMinimo}`)
      .join('. ')
    alertas.push({
      id: 'stock-bajo',
      nivel: 'atencion',
      titulo: bajos.length === 1 ? `Falta reponer ${nombre(orden[0].productoId)}` : `Falta reponer ${bajos.length} productos`,
      detalle: detalle + (bajos.length > 2 ? `, y ${bajos.length - 2} más.` : '.'),
      accion: { texto: 'Ver qué reponer', a: VER_REPONER },
    })
  }
  const negativos = d.stocks.filter((s) => s.cantidad < 0)
  if (negativos.length > 0) {
    alertas.push({
      id: 'stock-negativo',
      nivel: 'atencion',
      titulo: `${negativos.length} ${plural(negativos.length, 'producto quedó', 'productos quedaron')} con stock negativo`,
      detalle: `Se vendió más de lo que había anotado (${enumerar(negativos.map((s) => nombre(s.productoId)))}). Cuenta el estante para corregirlo.`,
      accion: { texto: 'Recontar', a: '/inventario?ver=con-faltante' },
    })
  }
  return alertas
}

function alertasDeVencimientos(d: DatosParaLasAlertas): Alerta[] {
  if (!d.porVencer) return []
  const alertas: Alerta[] = []
  const vencidos = d.porVencer.filter((l) => l.diasRestantes < 0 && l.enRiesgo > 0)
  if (vencidos.length > 0) {
    alertas.push({
      id: 'vencidos',
      nivel: 'urgente',
      titulo: vencidos.length === 1 ? `${vencidos[0].nombre} está vencido` : `Hay ${vencidos.length} productos vencidos en el estante`,
      detalle: `Sácalos de la venta y anótalos como merma: ${enumerar(vencidos.map((l) => l.nombre))}.`,
      accion: { texto: 'Ver vencimientos', a: '/inventario?ver=vencimientos' },
    })
  }
  const pronto = d.porVencer
    .filter((l) => l.diasRestantes >= 0 && l.diasRestantes <= DIAS_PARA_VENCER_EN_ALERTA && l.enRiesgo > 0)
    .sort((a, b) => a.diasRestantes - b.diasRestantes)
  if (pronto.length > 0) {
    const primero = pronto[0]
    const cuando = primero.diasRestantes === 0 ? 'hoy' : primero.diasRestantes === 1 ? 'mañana' : `en ${primero.diasRestantes} días`
    alertas.push({
      id: 'por-vencer',
      nivel: 'atencion',
      titulo: pronto.length === 1 ? `${primero.nombre} vence ${cuando}` : `${pronto.length} productos vencen esta semana`,
      detalle:
        pronto.length === 1
          ? `Quedan ${primero.enRiesgo}: ponlos adelante o en oferta antes de perderlos.`
          : `El primero vence ${cuando}: ${enumerar(pronto.map((l) => l.nombre))}. Ponlos adelante o en oferta.`,
      accion: { texto: 'Ver vencimientos', a: '/inventario?ver=vencimientos' },
    })
  }
  return alertas
}

function alertaDeCaja(d: DatosParaLasAlertas): Alerta[] {
  if (!d.cajaAbierta) return []
  const abierta = new Date(d.cajaAbierta.fecha)
  if (Number.isNaN(abierta.getTime()) || mismoDiaDelNegocio(abierta, d.ahora, d.finDelDia)) return []
  const cuando = abierta.toLocaleDateString('es-CL', { weekday: 'long', day: 'numeric' })
  const hora = abierta.toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', hour12: false })
  return [
    {
      id: 'caja-abierta',
      nivel: 'urgente',
      titulo: `La caja quedó abierta desde el ${cuando}`,
      detalle: `Se abrió a las ${hora} y no se cerró. Ciérrala contando la plata, así el día de hoy parte de cero y cuadra.`,
      accion: { texto: 'Cerrar la caja', a: '/caja' },
    },
  ]
}

/**
 * Cuántas boletas se emiten por día, mirando los últimos 7 días del negocio.
 * `null` si no hay ventas con boleta para medir.
 */
export function boletasPorDia(ventas: VentaParaElRitmo[], ahora: Date): number | null {
  const desde = ahora.getTime() - 7 * 24 * 60 * 60 * 1000
  const boletas = ventas.filter((v) => {
    const t = new Date(v.fecha).getTime()
    return v.tipoDocumento === 'boleta' && v.estado !== 'anulada' && t >= desde && t <= ahora.getTime()
  }).length
  return boletas > 0 ? boletas / 7 : null
}

function alertasDelSii(d: DatosParaLasAlertas): Alerta[] {
  if (!d.emiteConSii || !d.preparacion) return []
  const alertas: Alerta[] = []
  const config = '/configuracion?pestana=sii'
  if (d.preparacion.certificado === 'vencido') {
    alertas.push({
      id: 'certificado-vencido',
      nivel: 'urgente',
      titulo: 'Venció tu certificado digital',
      detalle: 'Sin él las boletas no se pueden firmar. Renuévalo y súbelo de nuevo.',
      accion: { texto: 'Ir a la pestaña SII', a: config },
    })
  }
  const folios = d.preparacion.folios?.[CODIGO_BOLETA]
  if (typeof folios !== 'number') return alertas
  if (folios <= 0) {
    alertas.push({
      id: 'folios-agotados',
      nivel: 'urgente',
      titulo: 'Se acabaron los folios de boleta',
      detalle: 'Las ventas siguen, pero quedan sin boleta hasta que cargues más.',
      accion: { texto: 'Cargar folios', a: config },
    })
    return alertas
  }
  const ritmo = d.ventas ? boletasPorDia(d.ventas, d.ahora) : null
  if (ritmo !== null) {
    const dias = Math.floor(folios / ritmo)
    if (dias <= DIAS_DE_FOLIOS_PARA_AVISAR) {
      alertas.push({
        id: 'folios-pocos',
        nivel: 'atencion',
        titulo: dias <= 1 ? 'Los folios de boleta se acaban mañana' : `Te quedan folios de boleta para unos ${dias} días`,
        detalle: `Quedan ${folios}, y esta semana emitiste unas ${Math.round(ritmo)} boletas al día. Pide más antes de que se acaben.`,
        accion: { texto: 'Cargar folios', a: config },
      })
    }
  } else if (folios <= FOLIOS_PARA_AVISAR_SIN_RITMO) {
    alertas.push({
      id: 'folios-pocos',
      nivel: 'atencion',
      titulo: `Quedan ${folios} folios de boleta`,
      detalle: 'Pide más antes de que se acaben: sin folios, las ventas quedan sin boleta.',
      accion: { texto: 'Cargar folios', a: config },
    })
  }
  return alertas
}

function alertasDeFiado(d: DatosParaLasAlertas): Alerta[] {
  if (!d.deudores) return []
  const clientes = new Map((d.clientes ?? []).map((c) => [c.id, c]))
  const nombre = (id: string) => clientes.get(id)?.nombre ?? 'Un cliente'
  const alertas: Alerta[] = []
  const sobreElTope = d.deudores.deudores.filter((x) => {
    const tope = clientes.get(x.clienteId)?.topeFiado
    return typeof tope === 'number' && tope > 0 && x.saldoDeudor > tope
  })
  if (sobreElTope.length > 0) {
    const primero = sobreElTope[0]
    alertas.push({
      id: 'fiado-tope',
      nivel: 'atencion',
      titulo:
        sobreElTope.length === 1 ? `${nombre(primero.clienteId)} pasó su tope de fiado` : `${sobreElTope.length} clientes pasaron su tope de fiado`,
      detalle:
        sobreElTope.length === 1
          ? `Debe ${clp(primero.saldoDeudor)} y su tope es ${clp(clientes.get(primero.clienteId)?.topeFiado)}. Cóbrale antes de fiarle más.`
          : `${enumerar(sobreElTope.map((x) => nombre(x.clienteId)))}. Cóbrales antes de fiarles más.`,
      accion: { texto: 'Ver el fiado', a: '/fiado' },
    })
  }
  const viejos = d.deudores.deudores
    .filter((x) => x.saldoDeudor > 0 && typeof x.diasSinPagar === 'number' && x.diasSinPagar >= DIAS_DE_FIADO_PARA_AVISAR)
    .sort((a, b) => (b.diasSinPagar ?? 0) - (a.diasSinPagar ?? 0))
  if (viejos.length > 0) {
    const primero = viejos[0]
    alertas.push({
      id: 'fiado-viejo',
      nivel: 'atencion',
      titulo: viejos.length === 1 ? `${nombre(primero.clienteId)} lleva más de un mes sin pagar` : `${viejos.length} fiados llevan más de un mes sin pago`,
      detalle: `${nombre(primero.clienteId)} debe ${clp(primero.saldoDeudor)} hace ${primero.diasSinPagar} días.${viejos.length > 1 ? ` Y ${viejos.length - 1} más.` : ''} Lo que más espera es lo que menos se cobra.`,
      accion: { texto: 'Ver el fiado', a: '/fiado' },
    })
  }
  return alertas
}

/** Todas las alertas que corresponden hoy, las urgentes primero. */
export function alertasDelNegocio(d: DatosParaLasAlertas): Alerta[] {
  const todas = [...alertaDeCaja(d), ...alertasDeStock(d), ...alertasDeVencimientos(d), ...alertasDelSii(d), ...alertasDeFiado(d)]
  return [...todas.filter((a) => a.nivel === 'urgente'), ...todas.filter((a) => a.nivel === 'atencion')]
}
