import { describe, expect, it } from 'vitest'
import { duracionDe } from './Toaster'

describe('cuánto dura un aviso', () => {
  it('el que ofrece Deshacer da tiempo de llegar al botón', () => {
    const t = { id: 1, text: 'Cuenta vaciada', tone: 'ok' as const, accion: { texto: 'Deshacer', alTocar: () => {} } }
    expect(duracionDe(t)).toBeGreaterThanOrEqual(10000)
  })

  it('uno de éxito corto sin botón se va antes', () => {
    expect(duracionDe({ id: 1, text: 'Cuenta vaciada', tone: 'ok' })).toBeLessThan(10000)
  })
})
