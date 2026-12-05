import { describe, expect, it } from 'vitest'
import { nombreDelModulo } from './nombre-del-modulo'

describe('el nombre del módulo es el del menú', () => {
  it.each([
    ['fiscal', 'Documentos electrónicos', 'Boletas y facturas electrónicas'],
    ['encargos', 'Encargos con seña', 'Encargos'],
    ['servicios_terceros', 'Recargas y pago de cuentas', 'Recargas y cuentas'],
    ['vencimientos', 'Vencimientos', 'Por vencer'],
  ])('%s se muestra como en el menú', (clave, delServidor, esperado) => {
    expect(nombreDelModulo(clave, delServidor)).toBe(esperado)
  })

  it('lo que no está en el mapa se muestra como lo manda el servidor', () => {
    expect(nombreDelModulo('ventas', 'Ventas')).toBe('Ventas')
  })
})
