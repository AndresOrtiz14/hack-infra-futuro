import { describe, expect, it } from 'vitest'
import { anotarSesionCerrada, avisoAlEntrar, tomarAvisoDeSesionCerrada, trasPonerClaveNueva } from './aviso-al-entrar'

describe('lo que dice la pantalla de entrar al llegar desde otra', () => {
  it('después de poner la clave nueva, dice que ya se puede entrar con ella', () => {
    expect(avisoAlEntrar(trasPonerClaveNueva())).toBe('Listo, entra con tu clave nueva.')
  })

  it('llegando directo, sin estado, no dice nada', () => {
    expect(avisoAlEntrar(null)).toBeNull()
    expect(avisoAlEntrar(undefined)).toBeNull()
  })

  it('un estado que no conoce no se muestra: el estado lo puede poner cualquier pantalla', () => {
    expect(avisoAlEntrar({ aviso: 'otra-cosa' })).toBeNull()
    expect(avisoAlEntrar('clave-nueva')).toBeNull()
  })
})

describe('la sesión que se cerró sola', () => {
  function almacen() {
    const datos = new Map<string, string>()
    return {
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    }
  }

  it('al caer en entrar después de que venció la sesión, dice por qué', () => {
    const a = almacen()
    anotarSesionCerrada(a)
    expect(tomarAvisoDeSesionCerrada(a)).toContain('se cerró tu sesión')
  })

  it('lo dice una sola vez: recargar la pantalla de entrar no lo repite', () => {
    const a = almacen()
    anotarSesionCerrada(a)
    tomarAvisoDeSesionCerrada(a)
    expect(tomarAvisoDeSesionCerrada(a)).toBeNull()
  })

  it('si el servidor dijo por qué (la clave cambió en otro equipo), dice eso', () => {
    const a = almacen()
    anotarSesionCerrada(a, 'Tu clave cambió. Vuelve a entrar con la nueva.')
    expect(tomarAvisoDeSesionCerrada(a)).toBe('Tu clave cambió. Vuelve a entrar con la nueva.')

    anotarSesionCerrada(a, 'La sesión venció. Vuelve a entrar con tu clave.')
    expect(tomarAvisoDeSesionCerrada(a)).toBe('La sesión venció. Vuelve a entrar con tu clave.')
  })

  it('una frase técnica del servidor no se muestra: queda la de siempre', () => {
    const a = almacen()
    anotarSesionCerrada(a, 'Refresh token inválido o expirado')
    expect(tomarAvisoDeSesionCerrada(a)).toContain('se cerró tu sesión')
  })

  it('entrando normal, sin que se haya cerrado nada, no dice nada', () => {
    expect(tomarAvisoDeSesionCerrada(almacen())).toBeNull()
  })

  it('sin almacenamiento (modo privado) no rompe la pantalla', () => {
    const roto = {
      getItem: () => {
        throw new Error('bloqueado')
      },
      setItem: () => {
        throw new Error('bloqueado')
      },
      removeItem: () => undefined,
    }
    expect(() => anotarSesionCerrada(roto)).not.toThrow()
    expect(tomarAvisoDeSesionCerrada(roto)).toBeNull()
  })
})
