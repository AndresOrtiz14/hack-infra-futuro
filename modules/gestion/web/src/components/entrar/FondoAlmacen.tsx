import { useEffect, useMemo, useState, type CSSProperties } from 'react'
import { horaDelDibujo, type Hora } from './hora-del-dibujo'
import './portada-de-entrar.css'

/**
 * EL ALMACÉN DE FONDO DEL LOGIN (Danilo, 24-11-2026: "el login de higestio.com
 * como el del restaurant"). El restaurant tiene detrás de su entrar una cocina
 * dibujada a plumón con lavado; acá va un almacén de barrio con la misma mano:
 * las repisas, el mesón con la caja, la balanza, el refrigerador, el almacenero
 * y un cliente.
 *
 * - El dibujo es un módulo aparte (`fondos/almacen.ts`), que escribe su
 *   generador en `higestio-restaurant-demo/pack-de-marca/mockups/fondo-almacen/`
 *   (no se edita a mano). Se baja con su propio `import()`: mientras llega va
 *   el color liso de la hora, y el dibujo aparece encima sin mover nada.
 * - La hora del día cambia el dibujo: de 7 a 18 el día, hasta las 20:30 la
 *   tarde y después la noche. `?hora=dia|tarde|noche` la fuerza, para revisar.
 * - Todo lo que se mueve es CSS (transform y opacity); con "reducir
 *   movimiento" queda quieto.
 */

interface Fondo {
  raiz: string
  prefijo: string
  /** Si dibuja un reloj que marca la hora de verdad. */
  reloj: boolean
  css: string
  html: string
}

let cargado: Fondo | null = null
let pedido: Promise<Fondo> | null = null

function cargar(): Promise<Fondo> {
  if (pedido) return pedido
  pedido = import('./fondos/almacen').then((m) => {
    cargado = m.fondo
    return m.fondo
  })
  // Sin internet se queda el color liso, y se vuelve a pedir la próxima vez.
  pedido.catch(() => {
    pedido = null
  })
  return pedido
}


function horaForzada(): Hora | null {
  try {
    const forzada = new URLSearchParams(window.location.search).get('hora')
    return forzada === 'dia' || forzada === 'tarde' || forzada === 'noche' ? forzada : null
  } catch {
    return null
  }
}

function horaDeAhora(): Hora {
  const ahora = new Date()
  return horaForzada() ?? horaDelDibujo(ahora.getHours() + ahora.getMinutes() / 60)
}

/**
 * Las agujas del reloj de la pared, al abrir: la hora de verdad, o una fija si
 * la hora está forzada. De ahí el minutero sigue solo con su CSS (da la vuelta
 * en una hora), como el reloj de la cocina del restaurant.
 */
const HORA_FIJA: Record<Hora, [number, number]> = { dia: [12, 50], tarde: [19, 20], noche: [22, 35] }
function agujas(prefijo: string): CSSProperties {
  const forzada = horaForzada()
  const ahora = new Date()
  const [h, m] = forzada ? HORA_FIJA[forzada] : [ahora.getHours(), ahora.getMinutes()]
  return { [`--${prefijo}ang-h`]: `${(h % 12) * 30 + m * 0.5}deg`, [`--${prefijo}ang-m`]: `${m * 6}deg` } as CSSProperties
}

export function FondoAlmacen() {
  const [fondo, setFondo] = useState<Fondo | null>(() => cargado)
  // Si ya estaba bajado (se volvió al login) aparece al tiro; si llega ahora, aparece suave.
  const [aparece] = useState(() => cargado === null)
  const [hora, setHora] = useState<Hora>(horaDeAhora)
  useEffect(() => {
    if (fondo) return
    let vivo = true
    cargar().then(
      (f) => vivo && setFondo(f),
      () => undefined,
    )
    return () => {
      vivo = false
    }
  }, [fondo])
  useEffect(() => {
    const id = window.setInterval(() => setHora(horaDeAhora()), 300_000)
    return () => window.clearInterval(id)
  }, [])
  const marcado = useMemo(() => (fondo ? { __html: `<style>${fondo.css}</style>${fondo.html}` } : null), [fondo])
  const reloj = useMemo(() => (fondo?.reloj ? agujas(fondo.prefijo) : undefined), [fondo])
  return (
    <div className={`fe-fondo fe-${hora}`} aria-hidden="true">
      {fondo && marcado && (
        <div className={`fe-dibujo ${fondo.raiz} ${fondo.prefijo}${hora}${aparece ? ' fe-aparece' : ''}`} style={reloj} dangerouslySetInnerHTML={marcado} />
      )}
    </div>
  )
}
