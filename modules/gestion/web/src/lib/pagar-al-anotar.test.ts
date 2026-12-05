import { describe, expect, it } from 'vitest'
import type { Cuenta, DestinoPorMedio } from '../api/caja'
import {
  avisoAlAnotar,
  sinPuntoFinal,
  cuentasParaPagarAlAnotar,
  sumarDias,
  textoDelVencimiento,
  vencimientoPorDefecto,
} from './pagar-al-anotar'

function cuenta(c: Partial<Cuenta> & Pick<Cuenta, 'id' | 'nombre' | 'tipo'>): Cuenta {
  return { saldo: 0, activa: true, esPrincipal: false, categoria: null, fondoFijo: null, topeDeEfectivo: null, ...c }
}

const CAJA = cuenta({ id: 'caja', nombre: 'Caja', tipo: 'caja', esPrincipal: true })
const CAJA_FUERTE = cuenta({ id: 'fuerte', nombre: 'Caja fuerte', tipo: 'caja' })
const BANCO = cuenta({ id: 'banco', nombre: 'Banco Estado', tipo: 'banco' })
const OTRO_BANCO = cuenta({ id: 'banco2', nombre: 'Banco Chile', tipo: 'banco' })
const TRANSBANK = cuenta({ id: 'tbk', nombre: 'Transbank por cobrar', tipo: 'billetera_digital' })
const CERRADA = cuenta({ id: 'vieja', nombre: 'Banco viejo', tipo: 'banco', activa: false })
const TODAS = [TRANSBANK, CAJA_FUERTE, OTRO_BANCO, CAJA, BANCO, CERRADA]

describe('Desde qué cuenta se paga al anotar', () => {
  it('el efectivo sale de una caja, la principal primero', () => {
    const r = cuentasParaPagarAlAnotar(TODAS, [], 'efectivo')
    expect(r.opciones.map((c) => c.id)).toEqual(['caja', 'fuerte'])
    expect(r.sugerida?.id).toBe('caja')
  })

  it('la transferencia sale de un banco activo, nunca de Transbank', () => {
    const r = cuentasParaPagarAlAnotar(TODAS, [], 'transferencia')
    expect(r.opciones.map((c) => c.id)).toEqual(['banco2', 'banco'])
    expect(r.opciones.some((c) => c.id === 'tbk' || c.id === 'vieja')).toBe(false)
  })

  it('manda la cuenta que el negocio configuró para ese medio', () => {
    const destinos: DestinoPorMedio[] = [{ medio: 'transferencia', cuentaId: 'banco', cuentaNombre: 'Banco Estado', cuentaTipo: 'banco' }]
    expect(cuentasParaPagarAlAnotar(TODAS, destinos, 'transferencia').sugerida?.id).toBe('banco')
  })

  it('lo configurado que no es del tipo no se cuela: la transferencia configurada a Transbank sale del banco', () => {
    const destinos: DestinoPorMedio[] = [{ medio: 'transferencia', cuentaId: 'tbk', cuentaNombre: 'Transbank', cuentaTipo: 'billetera_digital' }]
    expect(cuentasParaPagarAlAnotar(TODAS, destinos, 'transferencia').sugerida?.tipo).toBe('banco')
  })

  it('sin banco no hay de dónde transferir', () => {
    expect(cuentasParaPagarAlAnotar([CAJA, TRANSBANK], [], 'transferencia')).toEqual({ opciones: [], sugerida: null })
  })

  it('la que se debe no pide cuenta', () => {
    expect(cuentasParaPagarAlAnotar(TODAS, [], 'debo')).toEqual({ opciones: [], sugerida: null })
  })
})

describe('Cuándo vence la que se debe', () => {
  it('a los treinta días del papel, cruzando el mes y el año', () => {
    expect(vencimientoPorDefecto('2026-10-25')).toBe('2026-11-24')
    expect(vencimientoPorDefecto('2026-12-15')).toBe('2027-01-14')
    expect(sumarDias('2028-02-28', 1)).toBe('2028-02-29')
  })

  it('sin fecha del papel (el campo se borró) no inventa un vencimiento', () => {
    expect(vencimientoPorDefecto('')).toBe('')
  })

  it('se lee con la fecha y los días que faltan', () => {
    expect(textoDelVencimiento('2026-11-24', '2026-10-25')).toBe('Vence el 24-11-2026, en 30 días')
    expect(textoDelVencimiento('2026-10-26', '2026-10-25')).toBe('Vence el 26-10-2026, en 1 día')
    expect(textoDelVencimiento('2026-10-25', '2026-10-25')).toBe('Vence hoy')
    expect(textoDelVencimiento('2026-10-20', '2026-10-25')).toBe('Vencida el 20-10-2026, hace 5 días')
    expect(textoDelVencimiento('', '2026-10-25')).toBe('Sin fecha para pagarla')
  })
})

describe('Lo que se dice al terminar', () => {
  const acuse = { entraron: 3, lineas: 3 }

  it('la que se debe: lo que entró', () => {
    expect(avisoAlAnotar({ acuse, forma: 'debo', pago: null })).toEqual({
      texto: 'Compra anotada. Entraron al stock 3 de 3 renglones.',
      tono: 'ok',
    })
  })

  it('la pagada dice cómo y cuánto', () => {
    expect(avisoAlAnotar({ acuse: null, forma: 'efectivo', pago: { ok: true, total: 276465 } })).toEqual({
      texto: 'Compra anotada. Pagada en efectivo: $276.465.',
      tono: 'ok',
    })
  })

  it('si el pago falló, dice que la compra quedó anotada y que falta pagarla', () => {
    const r = avisoAlAnotar({ acuse, forma: 'transferencia', pago: { ok: false, motivo: 'No pudimos conectarnos.' } })
    expect(r).toEqual({
      texto:
        'Compra anotada. Entraron al stock 3 de 3 renglones. Pero el pago no se pudo anotar: No pudimos conectarnos. La compra quedó como deuda: págala desde la lista.',
      tono: 'error',
    })
  })
})

describe('El motivo dentro de la frase', () => {
  it('sin el punto final, para no dejar dos seguidos', () => {
    expect(sinPuntoFinal('Revisa tu conexión y vuelve a intentar. ')).toBe('Revisa tu conexión y vuelve a intentar')
    expect(sinPuntoFinal('sin saldo')).toBe('sin saldo')
  })
})
