import { describe, expect, it } from 'vitest'
import { textoDeLaClaveRepuesta } from './clave-repuesta'

describe('reponer la clave del dueño desde la consola (#147)', () => {
  it('arma lo que se le pasa al dueño: su dirección, su usuario, la clave y que la cambie', () => {
    const texto = textoDeLaClaveRepuesta({
      nombre: 'Rosa Pérez',
      subdominio: 'almacen-rosa',
      usuario: 'admin',
      clave: 'k7wp-3hxa-9mtd',
    })
    expect(texto).toContain('Hola Rosa')
    expect(texto).toContain('Dirección: almacen-rosa.higestio.com')
    expect(texto).toContain('Usuario: admin')
    expect(texto).toContain('Clave: k7wp-3hxa-9mtd')
    expect(texto).toContain('Cambiar mi clave')
  })
})
