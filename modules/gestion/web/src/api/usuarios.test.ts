import { afterEach, describe, expect, it, vi } from 'vitest'
import { usuariosApi } from './usuarios'

/**
 * CAMBIAR EL LOCAL CORTA LAS SESIONES de esa persona. Si el administrador se
 * cambia el local a sí mismo, el servidor le devuelve una sesión nueva, y
 * tiene que quedar guardada: si no, el siguiente pedido sale con la cortada y
 * lo saca del sistema.
 */
describe('cambiarle el local a una persona', () => {
  afterEach(() => vi.unstubAllGlobals())

  function servidor(respuesta: unknown) {
    const guardado = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => guardado.get(k) ?? null,
      setItem: (k: string, v: string) => guardado.set(k, v),
      removeItem: (k: string) => guardado.delete(k),
    })
    const llamadas: { url: string; metodo: string; cuerpo: unknown }[] = []
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, init?: RequestInit) => {
        llamadas.push({ url, metodo: init?.method ?? 'GET', cuerpo: JSON.parse(String(init?.body)) })
        const texto = respuesta === undefined ? '' : JSON.stringify(respuesta)
        return { ok: true, status: 200, text: async () => texto } as unknown as Response
      }),
    )
    return { guardado, llamadas }
  }

  it('el administrador que se cambia de local a sí mismo se queda con la sesión nueva', async () => {
    const { guardado, llamadas } = servidor({ accessToken: 'nuevo', refreshToken: 'renovar-nuevo' })

    await usuariosApi.corregir('u1', { sucursalId: 'norte' }, { esElMismo: true })

    expect(llamadas).toEqual([{ url: '/api/usuarios/u1', metodo: 'PATCH', cuerpo: { sucursalId: 'norte' } }])
    expect([...guardado.values()]).toEqual(expect.arrayContaining(['nuevo', 'renovar-nuevo']))
  })

  it('a otra persona se le cambia el local sin tocar la sesión de quien lo hace', async () => {
    const { guardado, llamadas } = servidor(undefined)

    await usuariosApi.corregir('u2', { sucursalId: 'norte' })

    expect(llamadas).toHaveLength(1)
    expect([...guardado.values()]).not.toContain('nuevo')
  })

  it('sacarse a sí mismo uno de sus otros locales también lo deja con la sesión nueva (24-10-2026)', async () => {
    const { guardado } = servidor({ accessToken: 'nuevo', refreshToken: 'renovar-nuevo' })

    await usuariosApi.corregir('u1', { otrosLocales: [] }, { esElMismo: true })

    expect([...guardado.values()]).toEqual(expect.arrayContaining(['nuevo', 'renovar-nuevo']))
  })

  it('sumarse un local sin que el servidor corte la sesión no rompe nada', async () => {
    const { guardado, llamadas } = servidor(undefined)

    await usuariosApi.corregir('u1', { otrosLocales: ['norte'] }, { esElMismo: true })

    expect(llamadas).toEqual([{ url: '/api/usuarios/u1', metodo: 'PATCH', cuerpo: { otrosLocales: ['norte'] } }])
    expect([...guardado.values()]).not.toContain('nuevo')
  })
})
