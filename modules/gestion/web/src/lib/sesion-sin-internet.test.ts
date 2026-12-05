import { describe, expect, it } from 'vitest'
import type { Configuracion } from '../api/config'
import type { Me } from '../api/types'
import { estaEnLaCaja, recordarSesionDeLaCaja, SESION_DE_LA_CAJA, sesionDeLaCaja } from './sesion-sin-internet'

/* LA CAJA INSTALADA ENTRA SIN INTERNET (30-10-2026), y solo ella. */

function almacen() {
  const datos = new Map<string, string>()
  return { getItem: (k: string) => datos.get(k) ?? null, setItem: (k: string, v: string) => void datos.set(k, v), datos }
}

const ME: Me = { usuarioId: 'u1', tenantId: 't1', esAdmin: false, modulos: ['ventas'] }
const CONFIG = { nombreFantasia: 'Los Aromos' } as unknown as Configuracion

describe('sesionDeLaCaja', () => {
  it('solo en la caja instalada', () => {
    expect(estaEnLaCaja('/caja-instalada')).toBe(true)
    expect(estaEnLaCaja('/caja-instalada/historial')).toBe(true)
    expect(estaEnLaCaja('/caja')).toBe(false)
    expect(estaEnLaCaja('/ventas')).toBe(false)
    expect(estaEnLaCaja('/caja-instalada-x')).toBe(false)
  })

  it('devuelve lo último que contestó el servidor, quién es y la configuración', () => {
    const a = almacen()
    recordarSesionDeLaCaja({ me: ME }, 'aromos', a)
    recordarSesionDeLaCaja({ config: CONFIG }, 'aromos', a)
    expect(sesionDeLaCaja('aromos', true, a)).toEqual({ me: ME, config: CONFIG })
  })

  it('sin la sesión guardada (los tokens) no abre nada', () => {
    const a = almacen()
    recordarSesionDeLaCaja({ me: ME }, 'aromos', a)
    expect(sesionDeLaCaja('aromos', false, a)).toBeNull()
  })

  it('lo de otro negocio no sirve', () => {
    const a = almacen()
    recordarSesionDeLaCaja({ me: ME }, 'aromos', a)
    expect(sesionDeLaCaja('otro', true, a)).toBeNull()
    a.datos.set(SESION_DE_LA_CAJA, 'no es json')
    expect(sesionDeLaCaja('aromos', true, a)).toBeNull()
  })
})
