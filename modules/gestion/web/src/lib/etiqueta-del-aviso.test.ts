import { describe, expect, it } from 'vitest'
import { etiquetaDelAviso } from './etiqueta-del-aviso'

const locales = [
  { id: 'centro', nombre: 'Centro' },
  { id: 'norte', nombre: 'Norte' },
] as never

describe('etiquetaDelAviso', () => {
  it('mirando todos los locales, el aviso de un local dice de cuál es', () => {
    expect(
      etiquetaDelAviso({ esParaTodoElTenant: true, sucursalId: 'centro' }, { alcance: 'consolidado', disponibles: locales }, 1),
    ).toBe('En Centro')
  })

  it('parado en el local no lo repite: ya se sabe dónde está', () => {
    expect(
      etiquetaDelAviso({ esParaTodoElTenant: true, sucursalId: 'centro' }, { alcance: 'una', disponibles: locales }, 1),
    ).toBe('Para todo el negocio')
  })

  it('sin local, como el servidor de antes, sigue diciendo lo de siempre', () => {
    expect(etiquetaDelAviso({ esParaTodoElTenant: true }, null, 3)).toBe('Para todo el negocio · Se repitió 3 veces')
    expect(etiquetaDelAviso({ esParaTodoElTenant: false }, null, 1)).toBeNull()
  })
})
