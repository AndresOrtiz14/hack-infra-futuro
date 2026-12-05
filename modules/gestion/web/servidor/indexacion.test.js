import { describe, expect, it } from 'vitest'
import { HOST_CANONICO, RUTAS_INDEXABLES, normalizarHost, reglaDeIndexacion } from './indexacion.js'

/** La regla para una petición, como la arma el servidor. */
function regla(host, url, esArchivo = false) {
  const ruta = decodeURIComponent(new URL(url, 'http://interno').pathname)
  return reglaDeIndexacion({ host: normalizarHost(host), ruta, url, esArchivo })
}

describe('normalizarHost', () => {
  it('minúsculas, sin puerto y sin el punto final', () => {
    expect(normalizarHost('HiGestio.com')).toBe('higestio.com')
    expect(normalizarHost('higestio.com:443')).toBe('higestio.com')
    expect(normalizarHost('higestio.com.')).toBe('higestio.com')
    expect(normalizarHost('WWW.HIGESTIO.COM.:8080')).toBe('www.higestio.com')
    expect(normalizarHost('[::1]:4173')).toBe('[::1]')
  })

  it('sin cabecera queda vacío, y vacío no es el host canónico', () => {
    expect(normalizarHost(undefined)).toBe('')
    expect(regla(undefined, '/')).toEqual({ robots: 'noindex, nofollow' })
  })
})

describe('reglaDeIndexacion', () => {
  it('www redirige a higestio.com conservando la ruta y la consulta', () => {
    expect(regla('www.higestio.com', '/terminos?x=1')).toEqual({ redirigir: 'https://higestio.com/terminos?x=1' })
    expect(regla('www.higestio.com', '/')).toEqual({ redirigir: 'https://higestio.com/' })
    // También los archivos: una imagen pedida por www es otra copia.
    expect(regla('www.higestio.com:443', '/robots.txt', true)).toEqual({ redirigir: 'https://higestio.com/robots.txt' })
  })

  it('www con una petición que no empieza con "/" va a la portada, nunca a otro sitio', () => {
    expect(reglaDeIndexacion({ host: 'www.higestio.com', ruta: '/', url: 'http://otro.cl/', esArchivo: false })).toEqual({
      redirigir: 'https://higestio.com/',
    })
  })

  it('un subdominio inventado, app y Railway no se indexan, ni sus archivos', () => {
    for (const host of [
      'zzz-no-existe-123.higestio.com',
      'donclaudiominimarket.higestio.com',
      'app.higestio.com',
      'higestio-production.up.railway.app',
      'localhost:4173',
      '127.0.0.1',
      'higestio.cl',
    ]) {
      expect(regla(host, '/'), host).toEqual({ robots: 'noindex, nofollow' })
      expect(regla(host, '/login'), host).toEqual({ robots: 'noindex, nofollow' })
      expect(regla(host, '/robots.txt', true), host).toEqual({ robots: 'noindex, nofollow' })
      expect(regla(host, '/marca/og-1200x630.png', true), host).toEqual({ robots: 'noindex, nofollow' })
    }
  })

  it('la boleta de un comprador no se indexa, no se siguen sus enlaces ni se guarda copia', () => {
    expect(regla('higestio.com', '/boleta/abc')).toEqual({ robots: 'noindex, nofollow, noarchive' })
    expect(regla('higestio.com', '/boleta/0b6c6a9e-2d1f-4a57-9a4e-6f0f4d1f2a11?x=1')).toEqual({
      robots: 'noindex, nofollow, noarchive',
    })
  })

  it('la consulta de boletas sin código sí se indexa: es la dirección impresa en cada boleta', () => {
    expect(regla('higestio.com', '/boleta')).toEqual({})
  })

  it('las páginas públicas se indexan, también las de contenido', () => {
    for (const ruta of RUTAS_INDEXABLES) expect(regla(HOST_CANONICO, ruta), ruta).toEqual({})
    expect(RUTAS_INDEXABLES.has('/sistema-para-botilleria')).toBe(true)
    expect(RUTAS_INDEXABLES.has('/guias/anular-boleta-electronica')).toBe(true)
  })

  it('/restaurantes se mudó: 301 a /sistema-para-restaurantes, con su consulta (24-11-2026)', () => {
    expect(regla('higestio.com', '/restaurantes')).toEqual({ redirigir: 'https://higestio.com/sistema-para-restaurantes' })
    expect(regla('higestio.com', '/restaurantes?utm_source=ig')).toEqual({ redirigir: 'https://higestio.com/sistema-para-restaurantes?utm_source=ig' })
    expect(RUTAS_INDEXABLES.has('/restaurantes')).toBe(false)
    // En un subdominio no se redirige nada: ahí la regla es no indexar.
    expect(regla('elsol.higestio.com', '/restaurantes')).toEqual({ robots: 'noindex, nofollow' })
  })

  it('las variantes de una página pública no: serían copias', () => {
    expect(regla('higestio.com', '/terminos/')).toEqual({ robots: 'noindex' })
    expect(regla('higestio.com', '/Terminos')).toEqual({ robots: 'noindex' })
    expect(regla('higestio.com', '/boleta/')).toEqual({ robots: 'noindex, nofollow, noarchive' })
  })

  it('el registro con su plan y su rubro, el ingreso y las pantallas del sistema no se indexan', () => {
    for (const url of [
      '/registro?plan=pyme&rubro=botilleria',
      '/login',
      '/olvide-mi-clave',
      '/nueva-clave?t=abc',
      '/verificar-correo?t=abc',
      '/pago-simulado',
      '/plataforma',
      '/pos',
      '/ventas/123',
      '/no-existe-xyz',
    ]) {
      expect(regla('higestio.com', url), url).toEqual({ robots: 'noindex' })
    }
  })

  it('los archivos de dist en higestio.com no llevan cabecera', () => {
    for (const ruta of ['/marca/og-1200x630.png', '/robots.txt', '/sitemap.xml', '/assets/index-abc.js']) {
      expect(regla('higestio.com', ruta, true), ruta).toEqual({})
    }
  })
})
