import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { huellasDeScriptsEnLinea, politicaDeContenido } from './cabeceras.js'
import { ORIGEN_CANONICO, PAGINAS, TITULO_DEL_CASCARON_HTML } from './metadatos.js'
import { TERMINOS_VERSION } from '../src/lib/version-de-los-terminos.ts'

const leer = (ruta) => readFileSync(new URL(`../${ruta}`, import.meta.url), 'utf8')

/**
 * LO QUE LEEN LOS BUSCADORES ANTES QUE NADA: robots.txt, el sitemap y el
 * cascarón (index.html) del que salen todas las páginas.
 */
describe('robots.txt', () => {
  const robots = leer('public/robots.txt')

  it('deja pasar a todos y dice dónde está el sitemap', () => {
    expect(robots).toBe('User-agent: *\nAllow: /\n\nSitemap: https://higestio.com/sitemap.xml\n')
  })

  it('no bloquea nada: el noindex va por cabecera, y Google tiene que poder pedir la página para leerlo', () => {
    expect(robots).not.toMatch(/Disallow/i)
  })
})

describe('sitemap.xml', () => {
  const sitemap = leer('public/sitemap.xml')
  const urls = [...sitemap.matchAll(/<url>\s*<loc>([^<]+)<\/loc>\s*<lastmod>([^<]+)<\/lastmod>\s*<\/url>/g)].map(
    ([, loc, lastmod]) => ({ loc, lastmod }),
  )

  it('es un urlset estándar con todas las páginas de la tabla, menos la consulta de boletas, en su orden', () => {
    expect(sitemap).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>\n<urlset xmlns="http:\/\/www.sitemaps.org\/schemas\/sitemap\/0.9">/)
    expect(urls.map((u) => u.loc)).toEqual(Object.keys(PAGINAS).filter((r) => r !== '/boleta').map((r) => `${ORIGEN_CANONICO}${r}`))
    expect(sitemap.match(/<url>/g)).toHaveLength(urls.length)
  })

  it('cada fecha es una fecha de verdad', () => {
    for (const { loc, lastmod } of urls) expect(lastmod, loc).toMatch(/^20\d{2}-[01]\d-[0-3]\d$/)
  })

  it('cada dirección es una página con cabeza propia, en el host que se indexa', () => {
    for (const { loc } of urls) {
      expect(loc.startsWith(ORIGEN_CANONICO), loc).toBe(true)
      expect(Object.keys(PAGINAS), loc).toContain(loc.slice(ORIGEN_CANONICO.length))
    }
  })

  it('la consulta de boletas no va: se indexa si la encuentran, pero no se ofrece', () => {
    expect(urls.map((u) => u.loc)).not.toContain(`${ORIGEN_CANONICO}/boleta`)
  })

  it('los términos y la privacidad cambiaron el día de su versión', () => {
    const fecha = (ruta) => urls.find((u) => u.loc === `${ORIGEN_CANONICO}${ruta}`)?.lastmod
    expect(fecha('/terminos')).toBe(TERMINOS_VERSION)
    expect(fecha('/privacidad')).toBe(TERMINOS_VERSION)
  })

  it('las fechas son de calendario, sin prioridad ni frecuencia: Google no las usa', () => {
    for (const { lastmod } of urls) expect(lastmod).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(sitemap).not.toMatch(/<priority>|<changefreq>/)
  })
})

describe('index.html, el cascarón de todas las pantallas', () => {
  const index = leer('index.html')

  it('trae el título que el servidor cambia en las páginas públicas, una sola vez', () => {
    expect(index.split(TITULO_DEL_CASCARON_HTML)).toHaveLength(2)
  })

  it('NO trae descripción, canonical ni Open Graph: serían de todas las pantallas y de todos los negocios', () => {
    expect(index).not.toMatch(/rel="canonical"|name="description"|property="og:|name="twitter:/)
  })

  it('dice que está en español de Chile', () => {
    expect(index).toMatch(/<html lang="es-CL">/)
  })

  /**
   * EL ÚNICO SCRIPT EN LÍNEA: marca la página con `con-js` (lo que espera al
   * scroll se esconde solo con JavaScript) y con `con-sesion` (el que ya es
   * cliente no ve la vitrina prerenderizada ni un cuadro).
   */
  const scripts = [...index.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(([, codigo]) => codigo)

  it('trae un solo script en línea, en <head> y antes de cualquier <link>', () => {
    expect(scripts).toHaveLength(1)
    const lugar = index.indexOf('<script>')
    expect(lugar).toBeLessThan(index.indexOf('</head>'))
    // La hoja de estilos la agrega Vite al armar, al final del <head>; los
    // íconos de la pestaña van antes y el script tiene que ganarles a todos.
    expect(lugar).toBeLessThan(index.indexOf('<link'))
    expect(scripts[0]).toContain("classList.add('con-js')")
    // Las letras salen de la casa (ver src/index.css): una hoja de Google en el
    // <head> vuelve a dejar la portada en blanco hasta conectarse a dos dominios.
    expect(index).not.toContain('fonts.googleapis.com')
    expect(scripts[0]).toContain("classList.add('con-sesion')")
  })

  it('mira la misma clave de sesión que el cliente de la API', () => {
    const cliente = leer('src/api/client.ts')
    const clave = /const K_ACCESS = '([^']+)'/.exec(cliente)?.[1]
    expect(clave).toBeDefined()
    expect(scripts[0]).toContain(`localStorage.getItem('${clave}')`)
  })

  it('pinta oscuro antes del primer cuadro solo con sesión, con la misma clave que lib/tema', () => {
    const clave = /CLAVE_TEMA = '([^']+)'/.exec(leer('src/lib/tema.ts'))?.[1]
    expect(clave).toBeDefined()
    expect(scripts[0]).toContain(`localStorage.getItem('${clave}')==='oscuro'`)
    // Adentro del `if` de la sesión: sin sesión se ve la vitrina o el ingreso, que van claros.
    expect(scripts[0].indexOf(`'${clave}'`)).toBeGreaterThan(scripts[0].indexOf("classList.add('con-sesion')"))
  })

  it('entra por su huella en la política de contenido, sin abrir unsafe-inline', () => {
    const huella = `'sha256-${createHash('sha256').update(scripts[0], 'utf8').digest('base64')}'`
    expect(huellasDeScriptsEnLinea(index)).toEqual([huella])
    const csp = politicaDeContenido({ huellas: huellasDeScriptsEnLinea(index) })
    const scriptSrc = csp.split(';').find((directiva) => directiva.trim().startsWith('script-src '))
    expect(scriptSrc?.trim().split(/\s+/)).toContain(huella)
    expect(scriptSrc).not.toContain("'unsafe-inline'")
  })
})
