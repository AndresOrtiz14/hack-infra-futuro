import { describe, expect, it } from 'vitest'
import { claveDelSitio, faltaLaVerificacion } from './verificacion-humana'

describe('el captcha al crear un negocio (#141)', () => {
  it('sin clave del sitio no hay captcha: el registro queda como siempre', () => {
    expect(claveDelSitio({})).toBeNull()
    expect(claveDelSitio({ VITE_TURNSTILE_SITE_KEY: '   ' })).toBeNull()
    expect(faltaLaVerificacion(null, null)).toBe(false)
  })

  it('con clave, falta hasta que Cloudflare contesta', () => {
    const clave = claveDelSitio({ VITE_TURNSTILE_SITE_KEY: ' 0x4AAAA ' })
    expect(clave).toBe('0x4AAAA')
    expect(faltaLaVerificacion(clave, null)).toBe(true)
    expect(faltaLaVerificacion(clave, '')).toBe(true)
    expect(faltaLaVerificacion(clave, 'respuesta-de-cloudflare')).toBe(false)
  })
})
