import { describe, expect, it } from 'vitest'
import { armarCsv } from './exportar'
import { FILAS_POR_ARCHIVO, columnasDeLaBitacora, juntarParaElArchivo } from './exportar-bitacora'
import { consultaDeBitacora, type RegistroDeAuditoria } from '../api/auditoria'

const fila: RegistroDeAuditoria = {
  id: '1',
  accion: 'otro',
  que: 'caja.retiro',
  usuarioId: 'u1',
  usuarioNombre: 'María Pérez',
  sucursalNombre: 'Local Centro',
  detalle: 'Sacó $12.500 del cajón: pago al gásfiter',
  occurredOn: '2026-10-18T17:32:00.000Z',
}

describe('la bitácora en Excel', () => {
  it('una fila con persona, local, qué pasó y el detalle', () => {
    const csv = armarCsv(columnasDeLaBitacora(), [fila])
    const [encabezado, linea] = csv.replace('﻿', '').split('\r\n')
    expect(encabezado).toBe('Fecha y hora;Persona;Local;Qué pasó;Detalle')
    expect(linea).toContain(';María Pérez;Local Centro;Sacó plata;Sacó $12.500 del cajón: pago al gásfiter')
  })

  it('lo que hizo el sistema solo sale a nombre del sistema', () => {
    const csv = armarCsv(columnasDeLaBitacora(), [{ ...fila, usuarioNombre: null, sucursalNombre: null }])
    expect(csv).toContain(';El sistema;;')
  })
})

describe('la consulta de la bitácora', () => {
  it('no manda los filtros vacíos (un usuarioId en blanco es un error del servidor)', () => {
    expect(consultaDeBitacora({ usuarioId: '', que: 'caja', desde: '2026-10-01' })).toBe(
      '/auditoria?que=caja&desde=2026-10-01',
    )
    expect(consultaDeBitacora({})).toBe('/auditoria')
  })

  it('agrega el cursor y el límite cuando vienen', () => {
    expect(consultaDeBitacora({}, 'abc', 500)).toBe('/auditoria?cursor=abc&limite=500')
  })
})

/**
 * #93 (revisión del 28-11-2026): la descarga se cortaba en 10.000 filas sin
 * avisar. El dueño creía tener todo y le faltaba lo más viejo.
 */
describe('la bitácora que no entra en un archivo', () => {
  /** Un servidor con `total` filas, de a páginas, con cursor. */
  const servidor = (total: number) => async (cursor: string | undefined, limite: number) => {
    const desde = cursor === undefined ? 0 : Number(cursor)
    const hasta = Math.min(desde + limite, total)
    const registros = Array.from({ length: hasta - desde }, (_, i) => ({ ...fila, id: String(desde + i) }))
    return { registros, siguiente: hasta < total ? String(hasta) : null }
  }

  it('si hay más de 10.000, dice desde dónde sigue, y lo que sigue trae el resto', async () => {
    const pedir = servidor(FILAS_POR_ARCHIVO + 1_234)

    const primero = await juntarParaElArchivo(pedir)
    expect(primero.registros).toHaveLength(FILAS_POR_ARCHIVO)
    expect(primero.sigueDesde).not.toBeNull()

    const resto = await juntarParaElArchivo(pedir, primero.sigueDesde!)
    expect(resto.registros).toHaveLength(1_234)
    expect(resto.registros[0].id).toBe(String(FILAS_POR_ARCHIVO))
    expect(resto.sigueDesde).toBeNull()
  })

  it('si entra todo, no queda nada por bajar', async () => {
    const todo = await juntarParaElArchivo(servidor(FILAS_POR_ARCHIVO))
    expect(todo.registros).toHaveLength(FILAS_POR_ARCHIVO)
    expect(todo.sigueDesde).toBeNull()
  })
})
