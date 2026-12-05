import { describe, expect, it } from 'vitest'
import { abrirContando, claveDeApertura, montoPropuestoAlAbrir, sePuedeReabrir } from './apertura-de-caja'

describe('abrir la caja completa', () => {
  it('tras un cierre con faltante propone lo contado ($40.860) y no el saldo del sistema ($41.860)', () => {
    const cierres = [
      { estado: 'abierto', resumen: null },
      { estado: 'cerrado', resumen: { saldoFinal: 40860 } },
    ]
    expect(montoPropuestoAlAbrir(cierres, 41860)).toBe(40860)
  })

  it('salta los cierres reemplazados al reabrir', () => {
    const cierres = [
      { estado: 'reemplazado', resumen: { saldoFinal: 99999 } },
      { estado: 'cerrado', resumen: { saldoFinal: 20000 } },
    ]
    expect(montoPropuestoAlAbrir(cierres, 25000)).toBe(20000)
  })

  it('sin cierre anterior propone lo anotado', () => {
    expect(montoPropuestoAlAbrir([], 15000)).toBe(15000)
  })

  it('dos aperturas del mismo día no comparten la clave del ajuste', () => {
    const manana = claveDeApertura('caja-1', new Date(2026, 8, 15, 9).getTime(), () => 0.111)
    const tarde = claveDeApertura('caja-1', new Date(2026, 8, 15, 16).getTime(), () => 0.222)
    expect(manana).not.toBe(tarde)
    expect(manana).not.toBe('apertura:2026-09-15:caja-1')
  })
})

describe('abrir contando', () => {
  const api = (respuesta: { saldoAlAbrir: number; ajusteAlAbrir?: number | null }) => {
    const llamadas: string[] = []
    return {
      llamadas,
      abrirCaja: async (_id: string, contado?: number) => {
        llamadas.push(`abrir:${contado}`)
        return respuesta
      },
      movimiento: async (_id: string, delta: number) => {
        llamadas.push(`movimiento:${delta}`)
      },
    }
  }

  it('tras un cierre con faltante, contar lo mismo que se contó al cerrar no anota otro faltante', async () => {
    // El servidor ya dejó la caja en lo contado al cerrar ($40.860): no hay diferencia.
    const a = api({ saldoAlAbrir: 40860, ajusteAlAbrir: 0 })
    expect(await abrirContando(a, 'caja-1', 40860, 'k')).toEqual({ saldoAlAbrir: 40860, ajuste: 0 })
    // Y la pantalla ya no anota ningún ajuste por su cuenta: lo hace el servidor.
    expect(a.llamadas).toEqual(['abrir:40860'])
  })

  it('la diferencia que dice el servidor es la que se muestra', async () => {
    const a = api({ saldoAlAbrir: 39860, ajusteAlAbrir: -1000 })
    expect(await abrirContando(a, 'caja-1', 39860, 'k')).toEqual({ saldoAlAbrir: 39860, ajuste: -1000 })
  })

  it('con un servidor de antes, la diferencia se anota después de abrir para que el cajón quede en lo contado', async () => {
    const a = api({ saldoAlAbrir: 41860 })
    expect(await abrirContando(a, 'caja-1', 40860, 'k')).toEqual({ saldoAlAbrir: 40860, ajuste: -1000 })
    expect(a.llamadas).toEqual(['abrir:40860', 'movimiento:-1000'])
  })
})

describe('reabrir un cierre', () => {
  it('solo el último cierre del local: uno viejo ya no ofrece el botón', () => {
    expect(sePuedeReabrir({ estado: 'cerrado', reabrible: true })).toBe(true)
    expect(sePuedeReabrir({ estado: 'cerrado', reabrible: false })).toBe(false)
    expect(sePuedeReabrir({ estado: 'reemplazado', reabrible: false })).toBe(false)
  })

  it('con un servidor que todavía no lo dice, se ofrece en los cerrados como antes', () => {
    expect(sePuedeReabrir({ estado: 'cerrado' })).toBe(true)
    expect(sePuedeReabrir({ estado: 'abierto' })).toBe(false)
  })
})
