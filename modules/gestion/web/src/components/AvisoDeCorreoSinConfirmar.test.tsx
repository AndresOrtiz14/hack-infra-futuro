import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

/**
 * EL AVISO DE ARRIBA DEL RESUMEN, DIBUJADO DE VERDAD.
 *
 * Con `renderToStaticMarkup`, como `Login.test.tsx`: se ve con qué abre el
 * Resumen, ya sabiendo si esta instalación manda correos.
 */

/** La persona que entró, con el correo sin confirmar. */
const usuario = {
  usuarioId: 'u1',
  tenantId: 't1',
  esAdmin: true,
  modulos: [],
  correo: 'rosa@losaromos.cl',
  correoConfirmado: false,
}

vi.mock('../lib/auth', () => ({ useAuth: () => ({ user: usuario }) }))

async function elAvisoSabiendo(hayCorreo: boolean): Promise<string> {
  vi.stubGlobal(
    'fetch',
    async () => ({ ok: true, json: async () => ({ google: true, correo: hayCorreo }) }) as unknown as Response,
  )
  const { preguntarSiHayCorreo } = await import('../lib/hay-correo')
  await preguntarSiHayCorreo()
  const { AvisoDeCorreoSinConfirmar } = await import('./AvisoDeCorreoSinConfirmar')
  return renderToStaticMarkup(createElement(AvisoDeCorreoSinConfirmar))
}

describe('AvisoDeCorreoSinConfirmar', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('SIN CORREO en la instalación no aparece: "Mandar de nuevo" prometería un enlace que no llega', async () => {
    expect(await elAvisoSabiendo(false)).toBe('')
  })

  it('con correo andando aparece, con "Mandar de nuevo"', async () => {
    const html = await elAvisoSabiendo(true)

    expect(html).toContain('Confirma tu correo para poder recuperar tu clave si la olvidas')
    expect(html).toContain('rosa@losaromos.cl')
    expect(html).toContain('Mandar de nuevo')
  })
})
