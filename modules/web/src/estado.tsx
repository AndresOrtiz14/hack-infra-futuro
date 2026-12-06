// PLANTILLA: pendiente de validación de Danilo.
// Estado de la demo (no es una sesión real): qué hizo la pyme y qué pidió el banco.
// Vive en localStorage para que la pyme y el banco puedan ir en dos ventanas y se vean
// los cambios del otro lado al instante (evento `storage`).

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { CodigoFuente } from './config'
import { olvidarSesion } from './datos'

export interface EstadoDemo {
  entro: boolean
  conectadas: CodigoFuente[]
  revisado: boolean
  entrevistaVista: boolean
  compartido: boolean
  compartirFuentes: CodigoFuente[]
  bancoPidio: boolean
  pymeAcepto: boolean
  pymeRechazo: boolean
  siguiendo: boolean
  monto: number
  plazoMeses: number
}

const INICIAL: EstadoDemo = {
  entro: false,
  conectadas: [],
  revisado: false,
  entrevistaVista: false,
  compartido: false,
  compartirFuentes: [],
  bancoPidio: false,
  pymeAcepto: false,
  pymeRechazo: false,
  siguiendo: false,
  monto: 15_000_000,
  plazoMeses: 24,
}

const CLAVE = 'apta-demo-v1'

function leer(): EstadoDemo {
  try {
    return { ...INICIAL, ...JSON.parse(localStorage.getItem(CLAVE) ?? '{}') }
  } catch {
    return INICIAL
  }
}

interface Ctx {
  estado: EstadoDemo
  /** Acepta un objeto o una función del estado anterior (para cambios seguidos). */
  cambiar: (parcial: Partial<EstadoDemo> | ((prev: EstadoDemo) => Partial<EstadoDemo>)) => void
  reiniciar: () => void
}

const Contexto = createContext<Ctx | null>(null)

export function ProveedorEstado({ children }: { children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoDemo>(leer)

  useEffect(() => {
    const alCambiar = (e: StorageEvent) => {
      if (e.key === CLAVE) setEstado(leer())
    }
    window.addEventListener('storage', alCambiar)
    return () => window.removeEventListener('storage', alCambiar)
  }, [])

  const cambiar = useCallback((parcial: Partial<EstadoDemo> | ((prev: EstadoDemo) => Partial<EstadoDemo>)) => {
    setEstado((prev) => {
      const nuevo = { ...prev, ...(typeof parcial === 'function' ? parcial(prev) : parcial) }
      // Otro monto o plazo es otra sesión en el servidor: sus dudas parten abiertas y la entrevista, de cero.
      if (nuevo.monto !== prev.monto || nuevo.plazoMeses !== prev.plazoMeses) nuevo.entrevistaVista = false
      localStorage.setItem(CLAVE, JSON.stringify(nuevo))
      return nuevo
    })
  }, [])

  const reiniciar = useCallback(() => {
    localStorage.removeItem(CLAVE)
    olvidarSesion() // la sesión del servidor también: la pyme parte de cero
    setEstado(INICIAL)
  }, [])

  return <Contexto.Provider value={{ estado, cambiar, reiniciar }}>{children}</Contexto.Provider>
}

export function useDemo(): Ctx {
  const c = useContext(Contexto)
  if (!c) throw new Error('useDemo fuera de ProveedorEstado')
  return c
}
