import { describe, expect, it } from 'vitest'
import {
  documentoAlCobrar,
  documentosDeLaCaja,
  hayUnCuadroAbierto,
  letraDelCobro,
  LISTA_DE_TECLAS,
  moverMarcado,
  teclaEnLaCuenta,
} from './teclas'
import codigoDelCobro from '../components/Cobrar.tsx?raw'

const tecla = (key: string, extra: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean }> = {}) => ({
  key,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  ...extra,
})

describe('letraDelCobro', () => {
  it('elige el medio y el documento con una letra, en mayúscula o minúscula', () => {
    expect(letraDelCobro(tecla('e'), false, true)).toEqual({ tipo: 'medio', medio: 'efectivo' })
    expect(letraDelCobro(tecla('D'), false, true)).toEqual({ tipo: 'medio', medio: 'debito' })
    expect(letraDelCobro(tecla('b'), false, true)).toEqual({ tipo: 'documento', documento: 'boleta' })
    expect(letraDelCobro(tecla('a'), false, true)).toEqual({ tipo: 'documento', documento: 'factura' })
  })

  it('no hace nada escribiendo el nombre del cliente ni con Ctrl o Cmd', () => {
    expect(letraDelCobro(tecla('e'), true, true)).toBeNull()
    expect(letraDelCobro(tecla('c', { ctrlKey: true }), false, true)).toBeNull()
    expect(letraDelCobro(tecla('c', { metaKey: true }), false, true)).toBeNull()
    expect(letraDelCobro(tecla('x'), false, true)).toBeNull()
  })
})

/**
 * CON SII, LA CAJA NO OFRECE EL INTERNO (H4 del 03-12-2026). La tecla I subía
 * la venta como comprobante interno sin clave y sin rastro: el hallazgo D por
 * otra puerta. Sin SII, el interno es lo único que hay, como siempre.
 */
describe('El comprobante interno en la caja instalada', () => {
  it('con SII la tecla I no hace nada; sin SII ninguna letra elige documento', () => {
    expect(letraDelCobro(tecla('i'), false, true)).toBeNull()
    expect(letraDelCobro(tecla('I'), false, true)).toBeNull()
    expect(letraDelCobro(tecla('b'), false, false)).toBeNull()
    expect(letraDelCobro(tecla('i'), false, false)).toBeNull()
    expect(letraDelCobro(tecla('e'), false, false)).toEqual({ tipo: 'medio', medio: 'efectivo' })
  })

  it('con SII se ofrecen boleta y factura; sin SII solo el interno', () => {
    expect(documentosDeLaCaja(true)).toEqual(['boleta', 'factura'])
    expect(documentosDeLaCaja(false)).toEqual(['ticket'])
  })

  it('con SII nunca se cobra como interno; sin SII siempre', () => {
    expect(documentoAlCobrar('ticket', true)).toBe('boleta')
    expect(documentoAlCobrar('factura', true)).toBe('factura')
    expect(documentoAlCobrar('boleta', false)).toBe('ticket')
  })

  it('la lista de teclas ya no dice I', () => {
    const cobrar = LISTA_DE_TECLAS.find((g) => g.grupo === 'Cobrar')?.filas ?? []
    expect(cobrar.some(([teclas]) => teclas.includes('I'))).toBe(false)
  })

  it('el cuadro de cobrar dibuja los documentos de la caja y cobra con documentoAlCobrar', () => {
    expect(codigoDelCobro).toContain('documentosDeLaCaja(emiteConSii).map(')
    expect(codigoDelCobro).toContain('letraDelCobro(e, enTexto, emiteConSii)')
    expect(codigoDelCobro).toContain('tipoDocumento: documentoAlCobrar(tipoDocumento, emiteConSii)')
  })
})

describe('teclaEnLaCuenta', () => {
  it('con el buscador vacío, las flechas, + - y Supr van a la cuenta', () => {
    expect(teclaEnLaCuenta('ArrowUp', true)).toBe('arriba')
    expect(teclaEnLaCuenta('ArrowDown', true)).toBe('abajo')
    expect(teclaEnLaCuenta('+', true)).toBe('uno-mas')
    expect(teclaEnLaCuenta('-', true)).toBe('uno-menos')
    expect(teclaEnLaCuenta('Delete', true)).toBe('quitar')
  })

  it('con algo escrito, son del buscador', () => {
    for (const k of ['ArrowUp', 'ArrowDown', '+', '-', 'Delete']) expect(teclaEnLaCuenta(k, false)).toBeNull()
    expect(teclaEnLaCuenta('a', true)).toBeNull()
  })
})

describe('moverMarcado', () => {
  it('sube y baja sin salirse de la lista', () => {
    const ids = ['a', 'b', 'c']
    expect(moverMarcado(ids, 'b', 'arriba')).toBe('a')
    expect(moverMarcado(ids, 'a', 'arriba')).toBe('a')
    expect(moverMarcado(ids, 'b', 'abajo')).toBe('c')
    expect(moverMarcado(ids, 'c', 'abajo')).toBe('c')
  })

  it('sin marcado, o con uno que ya no está, marca el último', () => {
    expect(moverMarcado(['a', 'b'], null, 'arriba')).toBe('b')
    expect(moverMarcado(['a', 'b'], 'z', 'abajo')).toBe('b')
    expect(moverMarcado([], null, 'abajo')).toBeNull()
  })
})

describe('hayUnCuadroAbierto', () => {
  it('mira si hay un cuadro modal en la página', () => {
    expect(hayUnCuadroAbierto({ querySelector: () => null })).toBe(false)
    expect(hayUnCuadroAbierto({ querySelector: () => ({}) as Element })).toBe(true)
  })
})
