import { describe, expect, it } from 'vitest'
import { dondeSeVe } from './donde-se-ve'

describe('Dónde se ve un módulo', () => {
  it('sin dato no hay etiqueta: el servidor manda null para los que son pantalla del menú', () => {
    expect(dondeSeVe(null)).toBeNull()
    expect(dondeSeVe(undefined)).toBeNull()
    expect(dondeSeVe('   ')).toBeNull()
  })

  it('con dato, el texto tal cual', () => {
    expect(dondeSeVe('En Reportes.')).toBe('En Reportes.')
  })
})
