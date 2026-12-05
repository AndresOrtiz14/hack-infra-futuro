import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  API_POR_DEFECTO,
  cacheDeLaRuta,
  huellasDeScriptsEnLinea,
  origenDeLaApi,
  origenesDePosthog,
  politicaDeContenido,
} from './cabeceras.js'
import { crearServidor } from './servidor.js'

/** Una directiva de la política, partida en sus fuentes. */
function directiva(csp, nombre) {
  const encontrada = csp.split(';').map((d) => d.trim().split(/\s+/)).find(([n]) => n === nombre)
  return encontrada ? encontrada.slice(1) : null
}

describe('origenDeLaApi', () => {
  it('saca el origen de VITE_API_URL, sin la ruta', () => {
    expect(origenDeLaApi('https://api.higestio.com/api')).toBe('https://api.higestio.com')
    expect(origenDeLaApi('http://localhost:3220/api')).toBe('http://localhost:3220')
  })

  it('sin variable, relativa o rara, vale la de producción', () => {
    for (const valor of [undefined, '', '   ', '/api', 'no es una url', 'javascript:alert(1)']) {
      expect(origenDeLaApi(valor), String(valor)).toBe(API_POR_DEFECTO)
    }
  })
})

describe('huellasDeScriptsEnLinea', () => {
  it('saca la huella de cada script escrito en el HTML, no de los que traen src', () => {
    const codigo = 'window.tema = "claro"'
    const html = `<head><script type="module" src="/assets/index.js"></script><script>${codigo}</script></head>`
    const esperada = createHash('sha256').update(codigo).digest('base64')
    expect(huellasDeScriptsEnLinea(html)).toEqual([`'sha256-${esperada}'`])
  })

  it('el index.html de Vite, que no tiene ninguno, no agrega nada', () => {
    expect(huellasDeScriptsEnLinea('<script type="module" crossorigin src="/assets/index-x.js"></script>')).toEqual([])
  })
})

describe('politicaDeContenido', () => {
  const csp = politicaDeContenido({ origenApi: 'https://api.higestio.com' })

  it('ningún script en línea ni eval: solo lo nuestro, el botón de Google y el contador de Cloudflare', () => {
    expect(directiva(csp, 'script-src')).toEqual([
      "'self'",
      'https://accounts.google.com/gsi/client',
      'https://static.cloudflareinsights.com',
    ])
    expect(csp).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/)
  })

  it('la API, Google y el contador de Cloudflare son lo único con que se habla afuera', () => {
    expect(directiva(csp, 'connect-src')).toEqual([
      "'self'",
      'https://api.higestio.com',
      'https://accounts.google.com/gsi/',
      'https://cloudflareinsights.com',
    ])
  })

  it('cierra plugins, base, formularios hacia afuera y que otro sitio la meta en un iframe', () => {
    expect(directiva(csp, 'object-src')).toEqual(["'none'"])
    expect(directiva(csp, 'base-uri')).toEqual(["'self'"])
    expect(directiva(csp, 'form-action')).toEqual(["'self'"])
    expect(directiva(csp, 'frame-ancestors')).toEqual(["'none'"])
  })

  it('las letras salen de la casa, y el logo en data: y el timbre en blob: siguen cargando', () => {
    expect(directiva(csp, 'style-src')).not.toContain('https://fonts.googleapis.com')
    expect(directiva(csp, 'font-src')).toEqual(["'self'"])
    expect(directiva(csp, 'img-src')).toEqual(["'self'", 'data:', 'blob:'])
    expect(directiva(csp, 'worker-src')).toEqual(["'self'", 'blob:'])
  })

  it('un script en línea entra solo con su huella', () => {
    const conHuella = politicaDeContenido({ origenApi: API_POR_DEFECTO, huellas: ["'sha256-abc='"] })
    expect(directiva(conHuella, 'script-src')).toContain("'sha256-abc='")
  })
})

describe('el captcha del registro (Turnstile, #141)', () => {
  it('sin clave del sitio la política queda igual que antes', () => {
    expect(politicaDeContenido({ origenApi: API_POR_DEFECTO, turnstile: false })).toBe(
      politicaDeContenido({ origenApi: API_POR_DEFECTO }),
    )
    expect(politicaDeContenido({ origenApi: API_POR_DEFECTO })).not.toContain('challenges.cloudflare.com')
  })

  it('con clave deja pasar su script y su iframe, y nada más', () => {
    const csp = politicaDeContenido({ origenApi: API_POR_DEFECTO, turnstile: true })
    expect(directiva(csp, 'script-src')).toContain('https://challenges.cloudflare.com')
    expect(directiva(csp, 'frame-src')).toEqual(['https://accounts.google.com/gsi/', 'https://challenges.cloudflare.com'])
    expect(directiva(csp, 'connect-src')).not.toContain('https://challenges.cloudflare.com')
  })
})

describe('la medición de uso (PostHog)', () => {
  it('sin clave no se mide, y la política queda igual que antes', () => {
    for (const clave of [undefined, '', '   ']) {
      expect(origenesDePosthog({ clave, host: 'https://us.i.posthog.com' }), String(clave)).toBeNull()
    }
    expect(politicaDeContenido({ origenApi: API_POR_DEFECTO, posthog: null })).toBe(
      politicaDeContenido({ origenApi: API_POR_DEFECTO }),
    )
  })

  it('en la nube de Estados Unidos: los eventos a un origen, los archivos de la librería al de -assets', () => {
    expect(origenesDePosthog({ clave: 'phc_x' })).toEqual({
      datos: 'https://us.i.posthog.com',
      archivos: 'https://us-assets.i.posthog.com',
    })
    expect(origenesDePosthog({ clave: 'phc_x', host: 'https://us.i.posthog.com/' })).toEqual({
      datos: 'https://us.i.posthog.com',
      archivos: 'https://us-assets.i.posthog.com',
    })
  })

  it('con un proxy propio, los dos son el proxy; algo que no es https vuelve a Estados Unidos', () => {
    expect(origenesDePosthog({ clave: 'phc_x', host: 'https://m.higestio.com/ingesta' })).toEqual({
      datos: 'https://m.higestio.com',
      archivos: 'https://m.higestio.com',
    })
    for (const host of ['http://us.i.posthog.com', 'no es una url', 'javascript:alert(1)']) {
      expect(origenesDePosthog({ clave: 'phc_x', host }).datos, host).toBe('https://us.i.posthog.com')
    }
  })

  it('con clave abre exactamente lo que la librería necesita, y nada más', () => {
    const conPosthog = politicaDeContenido({
      origenApi: 'https://api.higestio.com',
      posthog: origenesDePosthog({ clave: 'phc_x' }),
    })
    expect(directiva(conPosthog, 'script-src')).toEqual([
      "'self'",
      'https://accounts.google.com/gsi/client',
      'https://static.cloudflareinsights.com',
      'https://us-assets.i.posthog.com',
    ])
    expect(directiva(conPosthog, 'connect-src')).toEqual([
      "'self'",
      'https://api.higestio.com',
      'https://accounts.google.com/gsi/',
      'https://cloudflareinsights.com',
      'https://us.i.posthog.com',
      'https://us-assets.i.posthog.com',
    ])
    // Lo demás no se mueve: ni scripts en línea, ni imágenes ni marcos de afuera.
    const sinPosthog = politicaDeContenido({ origenApi: 'https://api.higestio.com' })
    for (const nombre of ['default-src', 'style-src', 'img-src', 'frame-src', 'worker-src', 'object-src', 'frame-ancestors']) {
      expect(directiva(conPosthog, nombre), nombre).toEqual(directiva(sinPosthog, nombre))
    }
    expect(conPosthog).not.toMatch(/script-src[^;]*'unsafe-(inline|eval)'/)
  })
})

describe('cacheDeLaRuta', () => {
  it('los assets con huella en el nombre se guardan un año', () => {
    expect(cacheDeLaRuta('/assets/index-BFzcu5nU.js', true)).toBe('public, max-age=31536000, immutable')
  })

  it('el index.html y las rutas de la app se confirman siempre', () => {
    expect(cacheDeLaRuta('/', false)).toBe('no-cache')
    expect(cacheDeLaRuta('/index.html', true)).toBe('no-cache')
    expect(cacheDeLaRuta('/ventas', false)).toBe('no-cache')
  })

  it('un asset que no existe no se guarda un año', () => {
    expect(cacheDeLaRuta('/assets/viejo-123.js', false)).toBe('no-cache')
  })

  it('el logo, las fotos de la vitrina, los videos del tutorial y los favicon se guardan una semana', () => {
    for (const ruta of [
      '/marca/og-1200x630.png',
      '/marca/logo-barra.png',
      '/vitrina/vender.webp',
      '/aprende/vender-computador.mp4',
      '/organizaciones/incubaudec.png',
      '/favicon.png',
      '/favicon-96.png',
    ]) {
      expect(cacheDeLaRuta(ruta, true), ruta).toBe('public, max-age=604800')
    }
  })

  it('robots.txt y el sitemap se guardan una hora: un cambio llega el mismo día', () => {
    expect(cacheDeLaRuta('/robots.txt', true)).toBe('public, max-age=3600')
    expect(cacheDeLaRuta('/sitemap.xml', true)).toBe('public, max-age=3600')
  })

  it('lo que no existe en esas carpetas no se guarda: es un 404', () => {
    expect(cacheDeLaRuta('/marca/no-existe.png', false)).toBe('no-cache')
    expect(cacheDeLaRuta('/robots.txt', false)).toBe('no-cache')
  })

  it('lo demás de public queda como estaba, sin cabecera', () => {
    expect(cacheDeLaRuta('/favicon.svg', true)).toBeNull()
    expect(cacheDeLaRuta('/marcas/logo.png', true)).toBeNull()
  })
})

/**
 * EL SERVIDOR DE VERDAD, contra una carpeta de prueba: que las cabeceras
 * salgan en cada respuesta, también en los 404 y en las rutas de la app.
 */
describe('el servidor', () => {
  let raiz
  let servidor
  let base
  const codigo = 'console.log("en linea")'

  beforeAll(async () => {
    raiz = mkdtempSync(join(tmpdir(), 'higestio-dist-')) + '/'
    mkdirSync(join(raiz, 'assets'))
    writeFileSync(
      join(raiz, 'index.html'),
      `<!doctype html><html><head><script>${codigo}</script><script type="module" src="/assets/index-abc.js"></script></head><body></body></html>`,
    )
    writeFileSync(join(raiz, 'assets', 'index-abc.js'), 'export {}')
    servidor = crearServidor({ raiz, apiUrl: 'https://api.ejemplo.cl/api' })
    await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo))
    base = `http://127.0.0.1:${servidor.address().port}`
  })

  afterAll(async () => {
    await new Promise((listo) => servidor.close(listo))
    rmSync(raiz, { recursive: true, force: true })
  })

  const SIEMPRE = {
    'strict-transport-security': 'max-age=31536000; includeSubDomains',
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'strict-origin-when-cross-origin',
    'cross-origin-opener-policy': 'same-origin-allow-popups',
  }

  for (const ruta of ['/', '/login', '/assets/index-abc.js', '/.env', '/wp-config.php']) {
    it(`${ruta} sale con todas las cabeceras de seguridad`, async () => {
      const res = await fetch(base + ruta)
      for (const [nombre, valor] of Object.entries(SIEMPRE)) expect(res.headers.get(nombre), nombre).toBe(valor)
      expect(res.headers.get('permissions-policy')).toContain('camera=()')
      const csp = res.headers.get('content-security-policy')
      expect(csp).toContain("frame-ancestors 'none'")
      expect(directiva(csp, 'connect-src')).toContain('https://api.ejemplo.cl')
    })
  }

  it('el script en línea del index.html entra con su huella, calculada al arrancar', async () => {
    const res = await fetch(base + '/')
    const huella = createHash('sha256').update(codigo).digest('base64')
    expect(directiva(res.headers.get('content-security-policy'), 'script-src')).toContain(`'sha256-${huella}'`)
  })

  it('el index.html no se guarda sin preguntar, y el asset se guarda un año', async () => {
    expect((await fetch(base + '/ventas')).headers.get('cache-control')).toBe('no-cache')
    expect((await fetch(base + '/assets/index-abc.js')).headers.get('cache-control')).toBe(
      'public, max-age=31536000, immutable',
    )
  })

  it('lo que no existe sigue siendo 404', async () => {
    expect((await fetch(base + '/.env')).status).toBe(404)
  })

  it('sin la clave de PostHog, la política no lo nombra', async () => {
    expect((await fetch(base + '/')).headers.get('content-security-policy')).not.toContain('posthog')
  })
})

describe('el servidor con la medición de uso prendida', () => {
  let raiz
  let servidor
  let base

  beforeAll(async () => {
    raiz = mkdtempSync(join(tmpdir(), 'higestio-dist-')) + '/'
    writeFileSync(join(raiz, 'index.html'), '<!doctype html><html><head></head><body></body></html>')
    servidor = crearServidor({
      raiz,
      apiUrl: 'https://api.ejemplo.cl/api',
      posthog: { clave: 'phc_prueba', host: 'https://us.i.posthog.com' },
    })
    await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo))
    base = `http://127.0.0.1:${servidor.address().port}`
  })

  afterAll(async () => {
    await new Promise((listo) => servidor.close(listo))
    rmSync(raiz, { recursive: true, force: true })
  })

  it('deja pasar la librería y sus envíos a Estados Unidos', async () => {
    const csp = (await fetch(base + '/login')).headers.get('content-security-policy')
    expect(directiva(csp, 'script-src')).toContain('https://us-assets.i.posthog.com')
    expect(directiva(csp, 'connect-src')).toEqual(
      expect.arrayContaining(['https://us.i.posthog.com', 'https://us-assets.i.posthog.com']),
    )
  })
})
