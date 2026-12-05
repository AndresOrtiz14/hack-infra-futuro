import { describe, expect, it } from 'vitest'
import { armarCsv } from './exportar'
import { columnasDelHistorialDeCierres } from './exportar-cierres'
import type { CierreDelHistorial } from '../api/caja'

const base: CierreDelHistorial = {
  id: 'c1',
  cuentaId: 'caja',
  sucursalId: null,
  fecha: '2026-08-16T12:00:00.000Z',
  cerradoEn: '2026-08-16T23:00:00.000Z',
  estado: 'cerrado',
  reemplazadoPor: null,
  motivoReapertura: null,
  saldoAlAbrir: 20000,
  resumen: { cobros: 30000, egresos: 5000, ventasDelDia: 200000, saldoInicial: 20000, saldoFinal: 45000, descuadre: 0 },
  billetaje: null,
  lineas: [
    { medio: 'efectivo', esperado: 45000, declarado: 45000, descuadre: 0 },
    { medio: 'tarjeta', esperado: 120000, declarado: 115000, descuadre: -5000, operaciones: 6 },
    { medio: 'transferencia', esperado: 30000, declarado: null, descuadre: null },
  ],
  sinVoucher: false,
  retiros: [{ fecha: '2026-08-16T15:00:00.000Z', monto: 5000, motivo: 'pan' }],
  retirosTotal: 5000,
  abrioPor: 'admin',
  cerroPor: 'admin',
} as CierreDelHistorial

/** C5-RF4: una fila por cierre y una columna por medio (esperado, declarado, descuadre), más sin voucher y retiros. */
describe('el CSV del historial de cierres', () => {
  it('tiene una fila por cierre y tres columnas por medio', () => {
    const csv = armarCsv(columnasDelHistorialDeCierres(), [base])
    const [encabezado, fila] = csv.replace(/^﻿/, '').split('\r\n')
    expect(encabezado).toContain('Efectivo esperado;Efectivo declarado;Efectivo descuadre')
    expect(encabezado).toContain('Tarjeta esperado;Tarjeta declarado;Tarjeta descuadre')
    expect(encabezado).toContain('Sin voucher;Plata sacada')
    expect(fila).toContain('45000;45000;0') // efectivo
    expect(fila).toContain('120000;115000;-5000') // tarjeta
    expect(fila).toContain('30000;;') // transferencia sin declarar: vacío, no cero
    expect(fila).toContain(';no;5000;') // sin voucher no, retiros 5000
    expect(csv.split('\r\n')).toHaveLength(2)
  })

  it('un cierre viejo sin líneas saca el efectivo del resumen plano y deja los otros medios vacíos', () => {
    const viejo = { ...base, lineas: [], retiros: [], retirosTotal: 0 } as CierreDelHistorial
    const csv = armarCsv(columnasDelHistorialDeCierres(), [viejo])
    const fila = csv.split('\r\n')[1]
    expect(fila).toContain('45000;45000;0')
    expect(fila).toContain(';;;') // tarjeta vacía
  })

  it('un cierre reemplazado sale marcado con su motivo', () => {
    const reemplazado = { ...base, estado: 'reemplazado', reemplazadoPor: 'c2', motivoReapertura: 'faltó el sobre' } as CierreDelHistorial
    const fila = armarCsv(columnasDelHistorialDeCierres(), [reemplazado]).split('\r\n')[1]
    expect(fila).toContain(';reemplazado;')
    expect(fila.endsWith('faltó el sobre')).toBe(true)
  })
})
