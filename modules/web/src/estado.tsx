// PLANTILLA: pendiente de validación de Danilo.
// Estado de la demo (no es una sesión real): qué hizo la pyme y qué pidió el banco.
// Vive en localStorage para que la pyme y el banco puedan ir en dos ventanas y se vean
// los cambios del otro lado al instante (evento `storage`).

import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import type { CodigoFuente } from './config'
import { olvidarSesion } from './datos'

/** Lo que la pyme cuenta de sí misma en el onboarding (/pyme/datos). Es lo "declarado": se cruza con las fuentes. */
export interface DatosPyme {
  nombre: string
  rut: string
  cargo: 'representante' | 'socio' | 'trabajo'
  empresaRut: string
  empresaNombre: string
  rubro: string
  region: string
  desde: number
  ventasMes: number
  medios: string[]
  registro: string
  paraQue: string
}

export interface EstadoDemo {
  /** La pyme entró con su correo (/pyme/entrar). Sin ClaveÚnica: no se puede pedir por ley (Danilo, 06-12). */
  entro: boolean
  correo: string | null
  /** El onboarding terminado. null = la pyme todavía no cuenta quién es (el Marco la manda a /pyme/datos). */
  datos: DatosPyme | null
  /** El banco entró (correo de trabajo + código simulado, /banco/entrar). */
  bancoEntro: boolean
  conectadas: CodigoFuente[]
  /** Lo que trajo cada fuente al conectarla, en una línea. */
  conexiones: Partial<Record<CodigoFuente, string>>
  /** El subdominio de HiGestio que escribió la pyme (el código no se guarda). */
  subdominio: string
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
  correo: null,
  datos: null,
  bancoEntro: false,
  conectadas: [],
  conexiones: {},
  subdominio: '',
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
      // Otro monto o plazo es otra sesión en el servidor: sus dudas parten abiertas, la entrevista de cero y
      // las fuentes hay que conectarlas de nuevo (cada sesión tiene las suyas).
      if (nuevo.monto !== prev.monto || nuevo.plazoMeses !== prev.plazoMeses) {
        nuevo.entrevistaVista = false
        if (prev.conectadas.length) {
          nuevo.conectadas = []
          nuevo.conexiones = {}
        }
      }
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
