import { useEffect, useState, useSyncExternalStore } from 'react'
import type { BandejaDeVentasSinCobro, MedioParaCobrar, VentaSinCobro } from '../api/ventas-sin-cobro'
import {
  asegurarLaBandeja,
  laBandeja,
  leerLaBandejaAhora,
  recargarLaBandeja,
  suscribirALaBandeja,
  UNA_LECTURA_RECIENTE_MS,
} from './bandeja-de-ventas-sin-cobro'
import { cobrosVisibles, ventasEnVuelo, type CobroPendiente } from './cobros-pendientes'
import { useRefrescar } from './useRefrescar'

/**
 * LA BANDEJA DE LAS VENTAS SIN COBRO, como la lee la pantalla.
 *
 * La lista la pone el servidor (`api/ventas-sin-cobro`). Acá se decide qué se
 * muestra en cada lugar y qué frena el cierre, sin tocar la red: todo lo de
 * este archivo salvo el hook se prueba solo.
 */

/** "Boleta N° 816", "Comprobante interno N° 12". */
export function nombreDeLaVenta(v: Pick<VentaSinCobro, 'tipoDocumento' | 'correlativo' | 'folio'>): string {
  const tipo = v.tipoDocumento === 'factura' ? 'Factura' : v.tipoDocumento === 'ticket' ? 'Comprobante interno' : 'Boleta'
  const numero = v.folio ?? v.correlativo
  return numero === null ? tipo : `${tipo} N° ${numero}`
}

function mismoDia(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

/**
 * ¿Es de ahora? La del turno abierto de su local, o la de hoy en un negocio
 * que no abre la caja. Las demás son de un turno que ya se cerró: si su dinero
 * entró ese día, ya se contó en ese cierre, y cobrarla en el turno de hoy
 * haría que el cierre de hoy espere dinero que no está.
 */
export function esDeAhora(v: Pick<VentaSinCobro, 'delTurnoAbierto' | 'fecha'>, ahora: Date = new Date()): boolean {
  return v.delTurnoAbierto || mismoDia(new Date(v.fecha), ahora)
}

export interface Grupo {
  ventas: VentaSinCobro[]
  cantidad: number
  monto: number
}

function grupo(ventas: VentaSinCobro[]): Grupo {
  return { ventas, cantidad: ventas.length, monto: ventas.reduce((s, v) => s + v.pendiente, 0) }
}

export interface BandejaSeparada {
  /** Esperan cobro y son de ahora: las que el cajero resuelve en el mostrador. */
  deAhora: Grupo
  /** Esperan cobro y son de un turno ya cerrado: las revisa un administrador en Caja. */
  deAntes: Grupo
  /** Un administrador ya dejó constancia: falta emitir la nota de crédito. */
  porAnular: Grupo
}

export function separarBandeja(ventas: readonly VentaSinCobro[], ahora: Date = new Date()): BandejaSeparada {
  const esperan = ventas.filter((v) => v.seAnula === null)
  return {
    deAhora: grupo(esperan.filter((v) => esDeAhora(v, ahora))),
    deAntes: grupo(esperan.filter((v) => !esDeAhora(v, ahora))),
    porAnular: grupo(ventas.filter((v) => v.seAnula !== null)),
  }
}

export interface ALaVista {
  /** Las que se listan, con su botón para revisarlas. */
  enLista: VentaSinCobro[]
  /** Las de turnos ya cerrados que solo se cuentan, o `null` si se listan. */
  soloSeCuentan: Grupo | null
}

/**
 * QUÉ SE VE EN CADA LUGAR (29-11-2026). En Vender, las de ahora; las de
 * turnos ya cerrados solo se cuentan. En Caja, el administrador las ve todas;
 * el cajero, igual que en Vender: así nadie cobra en su turno una venta de
 * otro día "para limpiar la lista" y se deja un faltante a sí mismo.
 */
export function ventasALaVista(
  bandeja: BandejaSeparada,
  donde: { enCaja: boolean; esAdmin: boolean },
): ALaVista {
  const todas = donde.enCaja && donde.esAdmin
  return {
    enLista: todas ? [...bandeja.deAhora.ventas, ...bandeja.deAntes.ventas] : bandeja.deAhora.ventas,
    soloSeCuentan: todas ? null : bandeja.deAntes,
  }
}

/**
 * ¿SE PUEDE DEJAR COMO COBRADA EN SU DÍA? Solo la de un turno ya cerrado: si
 * su dinero entró ese día, ya se contó en ese cierre. La de ahora, si se cobró,
 * tiene el dinero en el cajón y se registra el cobro.
 */
export function sePuedeDejarCobradaEnSuDia(v: Pick<VentaSinCobro, 'delTurnoAbierto' | 'fecha'>, ahora: Date = new Date()): boolean {
  return !esDeAhora(v, ahora)
}

export interface FrenoDelCierre {
  /** Hay ventas de ESTE turno sin cobro: el cierre no sigue hasta cobrarlas o anularlas. */
  frena: boolean
  delTurno: Grupo
  /** Las de turnos anteriores: se avisan, pero no frenan (no son de este cajón). */
  deAntes: Grupo
}

/**
 * QUÉ FRENA EL CIERRE: las ventas del turno que se está cerrando que esperan
 * cobro. Cerrar con ellas afuera es la falla de siempre: si se cobraron, el
 * dinero está en el cajón y sobra; si alguien se lo llevó, el cierre cuadra y
 * nadie se entera. Cobrarla la puede hacer el cajero, y desde ahí el cierre la
 * espera (si no está, sale el faltante); anularla pide la clave de un
 * administrador. Las de turnos anteriores no frenan: no son de este cajón.
 */
export function frenoDelCierre(ventas: readonly VentaSinCobro[]): FrenoDelCierre {
  const esperan = ventas.filter((v) => v.seAnula === null)
  const delTurno = grupo(esperan.filter((v) => v.delTurnoAbierto))
  return { frena: delTurno.cantidad > 0, delTurno, deAntes: grupo(esperan.filter((v) => !v.delTurnoAbierto)) }
}

/**
 * EL FRENO DEL CIERRE CON UNA LECTURA DE AHORA (hallazgo 1.2 del ciclo del
 * 01-12). Las tres pantallas de cierre (Caja, la caja simple y la caja
 * instalada) lo piden justo antes de confirmar: la bandeja compartida puede
 * ser de hace una hora, y el servidor no frena el cierre por su cuenta. Las
 * ventas que esta pestaña está cobrando ahora no frenan, igual que en pantalla.
 */
export async function frenoConLaBandejaAlDia(): Promise<FrenoDelCierre> {
  const bandeja = await leerLaBandejaAhora()
  return frenoDelCierre(cobrosVisibles(bandeja?.ventas ?? [], ventasEnVuelo, Date.now()).visibles)
}

/** Lo que dice el cierre cuando la lectura de ahora trae ventas del turno sin cobro. */
export const NO_SE_CIERRA_CON_VENTAS_SIN_COBRO =
  'Hay ventas de este turno sin cobro. Cóbralas o anúlalas antes de cerrar la caja.'

/**
 * Al abrir el cierre se pide una lectura de ahora: el aviso y el botón ya
 * salen con la lista al día, sin esperar al reloj.
 */
export function useBandejaAlDiaAlCerrar(): void {
  useEffect(() => {
    void leerLaBandejaAhora()
  }, [])
}

/**
 * Una pantalla cobró o anuló una venta de la bandeja: todas las que la muestran
 * se ponen al día con UNA lectura (ver `bandeja-de-ventas-sin-cobro`).
 */
export function avisarQueCambioLaBandeja(): void {
  void recargarLaBandeja()
}

/**
 * EL MEDIO CON QUE SE INTENTÓ COBRAR (hallazgo F de la revisión del 30-11).
 * "Registrar el cobro" partía en Efectivo: si la venta fue con débito y la
 * cajera no lo cambiaba, el cajón esperaba billetes que no estaban. Ahora parte
 * sin elegir, salvo que este mostrador haya anotado el cobro que falló con un
 * solo medio: ese es. Con dos medios (paga con dos) no se adivina.
 */
export function medioQueSeIntento(ventaId: string, anotados: readonly Pick<CobroPendiente, 'ventaId' | 'medioPago'>[]): MedioParaCobrar | null {
  const medios = new Set(anotados.filter((c) => c.ventaId === ventaId).map((c) => c.medioPago))
  if (medios.size !== 1) return null
  const [medio] = medios
  return medio === 'efectivo' || medio === 'debito' || medio === 'credito' || medio === 'transferencia' ? medio : null
}

/**
 * La bandeja del servidor, al día y compartida por todas las pantallas (ver
 * `bandeja-de-ventas-sin-cobro`). Las ventas que ESTA pestaña está cobrando en
 * este momento no se muestran durante la gracia: si no, cada venta haría
 * aparecer el aviso rojo un instante.
 *
 * Si el servidor no contesta, `bandeja` queda en `null`: no se inventa una
 * lista vacía ni se frena nada.
 */
export function useVentasSinCobro(): { bandeja: BandejaDeVentasSinCobro | null; recargar: () => void } {
  const leida = useSyncExternalStore(suscribirALaBandeja, laBandeja, laBandeja)
  // Barato: solo pide si no hay lectura de este negocio y local (cambió el local).
  useEffect(() => {
    asegurarLaBandeja()
  })
  useRefrescar(() => asegurarLaBandeja(UNA_LECTURA_RECIENTE_MS))

  const [, setTic] = useState(0)
  const { visibles, revisarEnMs } = cobrosVisibles(leida?.ventas ?? [], ventasEnVuelo, Date.now())
  useEffect(() => {
    if (revisarEnMs === null) return
    const t = setTimeout(() => setTic((n) => n + 1), revisarEnMs + 50)
    return () => clearTimeout(t)
  }, [revisarEnMs, leida])

  return { bandeja: leida === null ? null : { ...leida, ventas: visibles }, recargar: avisarQueCambioLaBandeja }
}
