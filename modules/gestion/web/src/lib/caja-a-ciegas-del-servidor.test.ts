import { describe, expect, it } from 'vitest'
import { fichaDeCaja } from './diferencia-al-abrir'
import { estadoInicial, pasosDelCierre } from './cierre-por-medio'
import { lecturaDelConteo, ventasDelTurno } from './caja-simple'
import { saldoNegativoTrasPagar } from './cuenta-sugerida'
import { montoPropuestoAlAbrir } from './apertura-de-caja'
import type { Cuenta } from '../api/caja'

/**
 * DESDE EL 19-10 EL SERVIDOR LE MANDA AL CAJERO LOS NÚMEROS DEL CAJÓN EN NULL
 * (lo que debería haber, el saldo de la caja, lo esperado por medio). Las
 * pantallas no pueden inventar un $0 en su lugar ni dejar de funcionar.
 */
describe('lo que el servidor esconde al cajero', () => {
  it('la ficha del Resumen no dice "debería haber $0": dice que lo ve un administrador', () => {
    expect(fichaDeCaja({ cajas: [{ saldo: null }], turno: { abierta: true, enCajon: null } })).toEqual({
      titulo: 'Caja abierta',
      monto: '',
      detalle: 'lo que hay lo ve un administrador',
    })
    expect(fichaDeCaja({ cajas: [{ saldo: null }], turno: null }).monto).toBe('')
    // Al administrador, como siempre.
    expect(fichaDeCaja({ cajas: [{ saldo: 5000 }], turno: { abierta: true, enCajon: 5000 } }).monto).toBe('$5.000')
  })

  it('el cierre tiene los mismos pasos (salen de cuántos cobros hubo) y no prellena con "null"', () => {
    const lineas = [
      { medio: 'efectivo' as const, esperado: null, cantidadDeCobros: 3 },
      { medio: 'tarjeta' as const, esperado: null, cantidadDeCobros: 2 },
      { medio: 'transferencia' as const, esperado: 4000, cantidadDeCobros: 1 },
    ]
    expect(pasosDelCierre(lineas)).toEqual(['efectivo', 'tarjeta', 'transferencia'])
    expect(estadoInicial(lineas).declarado).toEqual({ transferencia: '4000' })
    expect(estadoInicial([{ medio: 'cheque', esperado: null, cantidadDeCobros: 1 }]).declarado).toEqual({})
  })

  it('sin lo esperado no hay veredicto, y las ventas del turno no suman null', () => {
    expect(lecturaDelConteo(null, 50000)).toEqual({ texto: '', tono: 'neutro' })
    expect(ventasDelTurno({ porMedio: [{ medio: 'debito', esperado: null }], movimientos: [], desde: '2026-10-19T12:00:00Z' }).maquina).toBe(0)
  })

  it('pagar con el cajón sin saldo no avisa un negativo inventado, y abrir propone 0', () => {
    expect(saldoNegativoTrasPagar({ saldo: null } as Cuenta, 5000)).toBeNull()
    expect(montoPropuestoAlAbrir([], null)).toBe(0)
  })
})
