import { describe, expect, it } from 'vitest'
import { RespuestaConError } from '../api/errores'
import { sacarPlata, type ApiParaSacar } from './sacar-plata'

function apiQueAnota(gastoResponde: 'bien' | 404 = 'bien') {
  const llamadas: string[] = []
  const api: ApiParaSacar = {
    gastoDelCajon: async (_id, input) => {
      if (gastoResponde === 404) throw new RespuestaConError('No existe', 404, null)
      llamadas.push(`gasto:${input.categoriaId}:${input.monto}`)
    },
    levantarPlata: async (_id, input) => {
      llamadas.push(`cuenta:${input.destinoId}:${input.monto}`)
    },
    retirarDelCajon: async (_id, input) => {
      llamadas.push(`retiro:${input.motivo}:${input.monto}`)
    },
  }
  return { api, llamadas }
}

describe('sacar plata, preguntando a dónde va', () => {
  it('un gasto del negocio queda en Gastos y NO se anota además un retiro (el cajón baja una vez)', async () => {
    const { api, llamadas } = apiQueAnota()
    const dicho = await sacarPlata(
      api,
      'caja',
      { destino: 'gasto', monto: 12000, categoriaId: 'luz', categoria: 'Luz', descripcion: 'Boleta de la luz' },
      'k',
    )
    expect(llamadas).toEqual(['gasto:luz:12000'])
    expect(dicho).toMatch(/Quedó en Gastos \(Luz\)/)
  })

  it('a otra cuenta va por la transferencia, y el retiro por el retiro', async () => {
    const { api, llamadas } = apiQueAnota()
    await sacarPlata(api, 'caja', { destino: 'cuenta', monto: 50000, destinoId: 'banco', nombreDestino: 'Banco', motivo: '' }, 'k')
    await sacarPlata(api, 'caja', { destino: 'retiro', monto: 5000, motivo: 'lo que se lleva el dueño' }, 'k2')
    expect(llamadas).toEqual(['cuenta:banco:50000', 'retiro:lo que se lleva el dueño:5000'])
  })

  it('con un servidor de antes, el gasto queda como retiro con la categoría y pide anotarlo en Gastos', async () => {
    const { api, llamadas } = apiQueAnota(404)
    const dicho = await sacarPlata(
      api,
      'caja',
      { destino: 'gasto', monto: 3000, categoriaId: 'aseo', categoria: 'Aseo', descripcion: 'Cloro' },
      'k',
    )
    expect(llamadas).toEqual(['retiro:Aseo: Cloro:3000'])
    expect(dicho).toMatch(/Anótalo también en Gastos/)
  })
})
