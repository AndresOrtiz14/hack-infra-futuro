import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ESPERA_DEL_FOLIO_AL_COBRAR,
  ESPERA_DEL_FOLIO_A_PEDIDO,
  guardarImprimirAlCobrar,
  imprimirAlCobrarGuardado,
  papelConElFolio,
  salePapelAhora,
} from './imprimir-al-cobrar'

describe('imprimir solo al cobrar', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('se queda puesto en este equipo', () => {
    const guardado = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => guardado.set(k, v),
      removeItem: (k: string) => guardado.delete(k),
    })
    expect(imprimirAlCobrarGuardado()).toBe(false)
    guardarImprimirAlCobrar(true)
    expect(imprimirAlCobrarGuardado()).toBe(true)
    guardarImprimirAlCobrar(false)
    expect(imprimirAlCobrarGuardado()).toBe(false)
  })

  it('sin almacenamiento no revienta: queda apagado', () => {
    vi.stubGlobal('localStorage', {
      getItem: () => {
        throw new Error('bloqueado')
      },
    })
    expect(imprimirAlCobrarGuardado()).toBe(false)
  })

  it('el comprobante interno sale al cobrar; la boleta espera su folio', () => {
    expect(salePapelAhora(true, 'ticket', 'cobrada')).toBe(true)
    expect(salePapelAhora(true, 'boleta', 'cobrada')).toBe(false)
    expect(salePapelAhora(true, 'boleta', 'con_folio')).toBe(true)
    expect(salePapelAhora(false, 'ticket', 'cobrada')).toBe(false)
  })
})

describe('el papel espera su folio', () => {
  it('al cobrar se espera el folio unos segundos, no menos de uno', () => {
    const espera = (ESPERA_DEL_FOLIO_AL_COBRAR.intentos - 1) * ESPERA_DEL_FOLIO_AL_COBRAR.esperaMs
    expect(espera).toBeGreaterThanOrEqual(3000)
    expect(espera).toBeLessThanOrEqual(6000)
    // Y a pedido, bastante más.
    expect((ESPERA_DEL_FOLIO_A_PEDIDO.intentos - 1) * ESPERA_DEL_FOLIO_A_PEDIDO.esperaMs).toBeGreaterThanOrEqual(20000)
  })

  it('sin folio no sale solo: se ofrece imprimirlo cuando llegue', () => {
    expect(papelConElFolio(true, null)).toBe('esperar_folio')
    expect(papelConElFolio(false, null)).toBe('esperar_folio')
  })

  it('con folio sale solo si imprime al cobrar', () => {
    expect(papelConElFolio(true, 4567)).toBe('imprimir')
    expect(papelConElFolio(false, 4567)).toBe('nada')
  })
})
