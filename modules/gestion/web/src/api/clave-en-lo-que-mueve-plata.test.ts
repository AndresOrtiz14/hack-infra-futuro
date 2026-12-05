import { afterEach, describe, expect, it, vi } from 'vitest'
import { gastosApi } from './gastos'
import { serviciosApi } from './servicios'
import { encargosApi } from './encargos'
import { comprasApi } from './proveedores'

/**
 * Revisión del front del 15-09: un gasto quedaba dos veces si se cortaba la
 * señal al guardarlo (la caja bajaba $7.000 en vez de $3.500). Gastos,
 * recargas y la seña de encargos mandan ahora la clave del intento, que el
 * servidor usa para no anotar dos veces el mismo reintento.
 */
describe('la clave del intento viaja en lo que mueve plata', () => {
  afterEach(() => vi.unstubAllGlobals())

  function servidor() {
    const cuerpos: Record<string, unknown>[] = []
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} })
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        cuerpos.push(JSON.parse(String(init?.body ?? '{}')))
        return { ok: true, status: 201, text: async () => '{"id":"x"}' } as unknown as Response
      }),
    )
    return cuerpos
  }

  it('el gasto', async () => {
    const cuerpos = servidor()
    await gastosApi.registrar(
      { categoriaId: 'c', descripcion: 'Bolsas', monto: 3500, fecha: '2026-09-22', cuentaId: 'k', medioPago: 'efectivo' },
      'clave-1',
    )
    expect(cuerpos[0]).toMatchObject({ monto: 3500, claveIdempotencia: 'clave-1' })
  })

  it('la recarga', async () => {
    const cuerpos = servidor()
    await serviciosApi.registrar('s', { recibido: 5000, cuentaId: 'k', medioPago: 'efectivo' }, 'clave-2')
    expect(cuerpos[0]).toMatchObject({ recibido: 5000, claveIdempotencia: 'clave-2' })
  })

  // Revisión del 28-11-2026: la compra sin número se cargaba dos veces con un reintento.
  it('la compra', async () => {
    const cuerpos = servidor()
    await comprasApi.registrar(
      {
        proveedorId: 'p',
        fecha: '2026-11-28T12:00:00.000Z',
        tipoDocumento: 'sin_documento',
        items: [{ productoId: 'x', descripcion: 'Zapallo', cantidad: 12, precioUnitario: 500, tasaIva: '19' }],
      },
      'clave-4',
    )
    expect(cuerpos[0]).toMatchObject({ tipoDocumento: 'sin_documento', claveIdempotencia: 'clave-4' })
  })

  it('el encargo con seña', async () => {
    const cuerpos = servidor()
    await encargosApi.tomar(
      { clienteId: 'c', fechaRetiro: '2026-09-30', items: [{ descripcion: 'Torta', cantidad: 1, precioUnitario: 35000 }], senia: 10000 },
      'clave-3',
    )
    expect(cuerpos[0]).toMatchObject({ senia: 10000, claveIdempotencia: 'clave-3' })
  })
})
