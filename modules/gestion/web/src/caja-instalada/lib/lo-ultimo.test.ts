import { describe, expect, it } from 'vitest'
import { ErrorDelSistemaError, RespuestaConError, SinConexionError } from '../../api/errores'
import { almacenEnMemoria } from './base-local'
import { claveDeLoUltimo, conRespaldo, type LoGuardado, type OpcionesDeLoUltimo } from './lo-ultimo'

/* LO ÚLTIMO QUE SE SUPO, PARA VENDER SIN INTERNET (30-10-2026). */

function opciones(enLinea = true, donde = { negocio: 'aromos', sucursal: 'local-1' }): OpcionesDeLoUltimo & { almacen: ReturnType<typeof almacenEnMemoria<LoGuardado>> } {
  return { almacen: almacenEnMemoria<LoGuardado>(), enLinea: () => enLinea, donde: () => donde }
}

describe('conRespaldo', () => {
  it('con internet trae del servidor y lo deja guardado', async () => {
    const o = opciones()
    expect(await conRespaldo('productos', async () => ['pan'], o)).toEqual(['pan'])
    await Promise.resolve()
    expect((await o.almacen.leer(claveDeLoUltimo('productos', o.donde())))?.valor).toEqual(['pan'])
  })

  it('sin internet usa lo guardado sin preguntar', async () => {
    const o = opciones()
    await conRespaldo('productos', async () => ['pan'], o)
    await Promise.resolve()
    let pregunto = false
    const sinRed = { ...o, enLinea: () => false }
    expect(
      await conRespaldo(
        'productos',
        async () => {
          pregunto = true
          return []
        },
        sinRed,
      ),
    ).toEqual(['pan'])
    expect(pregunto).toBe(false)
  })

  it('si la red o el servidor no contestan, lo guardado; si no hay nada, el error', async () => {
    const o = opciones()
    await conRespaldo('turno', async () => true, o)
    await Promise.resolve()
    expect(await conRespaldo('turno', () => Promise.reject(new SinConexionError()), o)).toBe(true)
    expect(await conRespaldo('turno', () => Promise.reject(new ErrorDelSistemaError(502)), o)).toBe(true)
    await expect(conRespaldo('clientes', () => Promise.reject(new SinConexionError()), o)).rejects.toBeInstanceOf(SinConexionError)
    await expect(conRespaldo('clientes', async () => [], { ...o, enLinea: () => false })).rejects.toBeInstanceOf(SinConexionError)
  })

  it('el no del servidor (4xx) no lo tapa lo guardado', async () => {
    const o = opciones()
    await conRespaldo('emisor', async () => ({ rut: '1' }), o)
    await Promise.resolve()
    await expect(conRespaldo('emisor', () => Promise.reject(new RespuestaConError('Sin permiso', 403, null)), o)).rejects.toThrow('Sin permiso')
  })

  it('cada negocio y cada local tiene lo suyo', async () => {
    const o = opciones()
    await conRespaldo('productos', async () => ['del local 1'], o)
    await Promise.resolve()
    const otroLocal = { ...o, enLinea: () => false, donde: () => ({ negocio: 'aromos', sucursal: 'local-2' }) }
    await expect(conRespaldo('productos', async () => [], otroLocal)).rejects.toBeInstanceOf(SinConexionError)
  })
})
