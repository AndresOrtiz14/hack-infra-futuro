import { describe, expect, it } from 'vitest'
import {
  claveDelAvisoDeFiado,
  marcarLeidoElAvisoDeFiado,
  textoDelAvisoDeFiado,
  yaLeyoElAvisoDeFiado,
} from './aviso-de-fiado'

/** Un localStorage de mentira, para no depender del navegador. */
function almacen(): Pick<Storage, 'getItem' | 'setItem'> {
  const datos = new Map<string, string>()
  return {
    getItem: (clave) => datos.get(clave) ?? null,
    setItem: (clave, valor) => void datos.set(clave, valor),
  }
}

describe('El aviso al dueño de a quién se le dio Fiado', () => {
  it('sin nadie a quien nombrar no hay aviso', () => {
    expect(textoDelAvisoDeFiado([])).toBeNull()
  })

  /**
   * EL CASO DEL MOSTRADOR. El dueño no marcó Fiado, pero su cajero fiaba todos
   * los días: se le dio para que no lo perdiera, y el dueño lo lee con nombre.
   */
  it('nombra a la persona y le dice al dueño cómo sacárselo', () => {
    const texto = textoDelAvisoDeFiado(['Juan'])
    expect(texto).toContain('A Juan le dimos el permiso de Fiado porque ya fiaba desde el mostrador')
    expect(texto).toContain('sácale Fiado en sus permisos')
  })

  it('con varias personas habla en plural y las junta como se dice', () => {
    expect(textoDelAvisoDeFiado(['Juan', 'María'])).toContain('A Juan y María les dimos')
    expect(textoDelAvisoDeFiado(['Juan', 'María', 'Pedro'])).toContain('A Juan, María y Pedro les dimos')
    expect(textoDelAvisoDeFiado(['Juan', 'María'])).toContain('ya fiaban')
    expect(textoDelAvisoDeFiado(['Juan', 'María'])).toContain('ahora ven cuánto debe el cliente')
    expect(textoDelAvisoDeFiado(['Juan'])).toContain('ahora ve cuánto debe el cliente')
  })

  it('en chileno de tuteo, sin voseo', () => {
    const texto = textoDelAvisoDeFiado(['Juan']) ?? ''
    expect(texto).toContain('quieres')
    expect(texto).not.toMatch(/querés|sacale|tenés/)
  })
})

describe('Lo que ya leyó', () => {
  it('una vez leído no se repite', () => {
    const local = almacen()
    expect(yaLeyoElAvisoDeFiado(local, 't1', ['u1'])).toBe(false)
    marcarLeidoElAvisoDeFiado(local, 't1', ['u1'])
    expect(yaLeyoElAvisoDeFiado(local, 't1', ['u1'])).toBe(true)
  })

  it('si aparece alguien más, vuelve', () => {
    const local = almacen()
    marcarLeidoElAvisoDeFiado(local, 't1', ['u1'])
    expect(yaLeyoElAvisoDeFiado(local, 't1', ['u1', 'u2'])).toBe(false)
  })

  it('si el dueño le saca Fiado a uno de los que ya leyó, el aviso no vuelve por eso', () => {
    const local = almacen()
    marcarLeidoElAvisoDeFiado(local, 't1', ['u1', 'u2'])
    expect(yaLeyoElAvisoDeFiado(local, 't1', ['u2'])).toBe(true)
  })

  it('se acuerda por negocio', () => {
    const local = almacen()
    marcarLeidoElAvisoDeFiado(local, 't1', ['u1'])
    expect(yaLeyoElAvisoDeFiado(local, 't2', ['u1'])).toBe(false)
    expect(claveDelAvisoDeFiado('t1')).not.toBe(claveDelAvisoDeFiado('t2'))
  })

  it('un valor que no es JSON cuenta como nada leído', () => {
    const local = almacen()
    local.setItem(claveDelAvisoDeFiado('t1'), 'no-es-json')
    expect(yaLeyoElAvisoDeFiado(local, 't1', ['u1'])).toBe(false)
  })

  it('sin almacenamiento no rompe: cuenta como no leído', () => {
    expect(yaLeyoElAvisoDeFiado(null, 't1', ['u1'])).toBe(false)
    expect(() => marcarLeidoElAvisoDeFiado(null, 't1', ['u1'])).not.toThrow()
    const roto = {
      getItem: () => {
        throw new Error('modo privado')
      },
      setItem: () => {
        throw new Error('modo privado')
      },
    }
    expect(yaLeyoElAvisoDeFiado(roto, 't1', ['u1'])).toBe(false)
    expect(() => marcarLeidoElAvisoDeFiado(roto, 't1', ['u1'])).not.toThrow()
  })
})
