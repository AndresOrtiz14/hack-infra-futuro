import { describe, expect, it } from 'vitest'
import { alApretarParaEntrar, alEntrar, alSoltarDespuesDeEntrar } from './seleccionar-al-entrar'

/** Un campo de mentira: anota si se marcó y si el soltar se frenó. */
function campo(conElFocoAdentro = false) {
  const doc = { activeElement: null as unknown }
  const c = {
    marcado: false,
    dataset: {} as Record<string, string | undefined>,
    ownerDocument: doc,
    select() {
      c.marcado = true
    },
  }
  if (conElFocoAdentro) doc.activeElement = c
  return c
}

function soltar(c: ReturnType<typeof campo>): boolean {
  let frenado = false
  alSoltarDespuesDeEntrar({ currentTarget: c, preventDefault: () => (frenado = true) })
  return frenado
}

describe('Entrar a un campo de plata', () => {
  it('marca el monto que hay, para que lo escrito lo reemplace', () => {
    const c = campo()
    alEntrar({ currentTarget: c })
    expect(c.marcado).toBe(true)
  })

  it('entrando con el clic, el soltar no desmarca lo marcado (Safari)', () => {
    const c = campo()
    alApretarParaEntrar({ currentTarget: c })
    alEntrar({ currentTarget: c })
    expect(soltar(c)).toBe(true)
  })

  it('solo el primer soltar: el segundo clic pone el cursor donde se apretó', () => {
    const c = campo()
    alApretarParaEntrar({ currentTarget: c })
    alEntrar({ currentTarget: c })
    soltar(c)
    expect(soltar(c)).toBe(false)
  })

  it('con el foco ya adentro, el clic no se toca', () => {
    const c = campo(true)
    alApretarParaEntrar({ currentTarget: c })
    expect(soltar(c)).toBe(false)
  })
})
