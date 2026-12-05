import { describe, expect, it } from 'vitest'
import { QUE_ES } from './que-es-esto'

describe('¿Qué es esto? para las palabras del SII', () => {
  it('explica folio, CAF, nota de crédito y certificado', () => {
    expect(Object.keys(QUE_ES).sort()).toEqual(['caf', 'certificado', 'folio', 'nota_credito'])
    expect(QUE_ES.folio.texto).toMatch(/Sin folios, la venta se cobra igual, pero la boleta no puede salir/)
    expect(QUE_ES.certificado.texto).toMatch(/renovarlo antes de que venza/)
  })

  it('en chileno, de tú y sin guiones largos', () => {
    for (const { titulo, texto } of Object.values(QUE_ES)) {
      expect(`${titulo} ${texto}`).not.toMatch(/[—–]|\b(tenés|podés|subí|descargá)\b/)
    }
  })
})
