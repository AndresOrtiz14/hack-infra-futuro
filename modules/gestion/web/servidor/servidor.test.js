import { createHash } from 'node:crypto'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { request } from 'node:http'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crearServidor } from './servidor.js'
import { PAGINAS, cabezaHtml } from './metadatos.js'

/**
 * EL SERVIDOR DE VERDAD, pidiendo con el Host a mano: qué puede guardar Google
 * en cada dirección, el 301 de www y la cabeza de las páginas públicas.
 *
 * Con `node:http` y no con `fetch`, porque `fetch` no deja elegir el Host.
 */
describe('el servidor según el host', () => {
  let raiz
  let servidor
  let puerto
  const CASCARON =
    '<!doctype html><html lang="es-CL"><head><meta charset="UTF-8" /><title>HiGestio</title></head><body><div id="root"></div></body></html>'

  // Una página aparte como la de la portada: sus letras y su script, adentro.
  const UN_DIA =
    '<!doctype html><html><head><style>@font-face{font-family:L;src:url(data:font/woff2;base64,AA)}</style></head><body><script>window.dia = 1</script></body></html>'

  beforeAll(async () => {
    raiz = mkdtempSync(join(tmpdir(), 'higestio-dist-')) + '/'
    mkdirSync(join(raiz, 'assets'))
    mkdirSync(join(raiz, 'marca'))
    writeFileSync(join(raiz, 'index.html'), CASCARON)
    writeFileSync(join(raiz, 'assets', 'index-abc.js'), 'export {}')
    writeFileSync(join(raiz, 'marca', 'og-1200x630.png'), 'png')
    writeFileSync(join(raiz, 'robots.txt'), 'User-agent: *\nAllow: /\n')
    mkdirSync(join(raiz, 'herramientas'))
    writeFileSync(join(raiz, 'herramientas', 'cuadre-de-caja-diario.xlsx'), 'PK planilla')
    writeFileSync(join(raiz, 'un-dia-con-higestio.html'), UN_DIA)
    servidor = crearServidor({ raiz, apiUrl: 'https://api.ejemplo.cl/api' })
    await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo))
    puerto = servidor.address().port
  })

  afterAll(async () => {
    await new Promise((listo) => servidor.close(listo))
    rmSync(raiz, { recursive: true, force: true })
  })

  /** Una petición con el Host que diga la prueba, como llega desde Cloudflare. */
  function pedir(host, ruta, metodo = 'GET') {
    return new Promise((listo, falla) => {
      const peticion = request(
        { host: '127.0.0.1', port: puerto, path: ruta, method: metodo, headers: { host } },
        (respuesta) => {
          let cuerpo = ''
          respuesta.setEncoding('utf8')
          respuesta.on('data', (trozo) => (cuerpo += trozo))
          respuesta.on('end', () => listo({ status: respuesta.statusCode, headers: respuesta.headers, cuerpo }))
        },
      )
      peticion.on('error', falla)
      peticion.end()
    })
  }

  it('www responde 301 a higestio.com con la ruta y la consulta, y con las cabeceras de seguridad', async () => {
    const res = await pedir('www.higestio.com', '/terminos?x=1')
    expect(res.status).toBe(301)
    expect(res.headers.location).toBe('https://higestio.com/terminos?x=1')
    expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'")
    expect(res.headers['strict-transport-security']).toBe('max-age=31536000; includeSubDomains')
    expect(res.headers['x-frame-options']).toBe('DENY')
    expect(res.cuerpo).toBe('')
  })

  it('www también redirige los archivos y lo que no existe', async () => {
    expect((await pedir('WWW.higestio.com:443', '/robots.txt')).headers.location).toBe('https://higestio.com/robots.txt')
    expect((await pedir('www.higestio.com', '/.env')).status).toBe(301)
  })

  for (const host of ['zzz-no-existe-123.higestio.com', 'app.higestio.com', 'higestio-production.up.railway.app']) {
    it(`${host} no se indexa, tampoco en la portada ni en robots.txt`, async () => {
      for (const ruta of ['/', '/login', '/robots.txt', '/assets/index-abc.js']) {
        const res = await pedir(host, ruta)
        expect(res.status, ruta).toBe(200)
        expect(res.headers['x-robots-tag'], ruta).toBe('noindex, nofollow')
      }
    })

    it(`${host} recibe el cascarón de siempre, sin la cabeza de la vitrina`, async () => {
      const res = await pedir(host, '/')
      expect(res.cuerpo).toContain('<title>HiGestio</title>')
      expect(res.cuerpo).not.toContain('rel="canonical"')
    })
  }

  it('la boleta de un comprador lleva noindex, nofollow y noarchive', async () => {
    const res = await pedir('higestio.com', '/boleta/abc')
    expect(res.status).toBe(200)
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow, noarchive')
    expect(res.cuerpo).toContain('<title>HiGestio</title>')
  })

  it('el ingreso, el registro y lo que no existe llevan noindex', async () => {
    for (const ruta of ['/login', '/registro?plan=pyme&rubro=botilleria', '/no-existe', '/terminos/', '/Terminos']) {
      const res = await pedir('higestio.com', ruta)
      expect(res.headers['x-robots-tag'], ruta).toBe('noindex')
      expect(res.cuerpo, ruta).toContain('<title>HiGestio</title>')
    }
  })

  it('un archivo que no existe sigue siendo 404, ahora con noindex', async () => {
    const res = await pedir('higestio.com', '/.env')
    expect(res.status).toBe(404)
    expect(res.headers['x-robots-tag']).toBe('noindex')
  })

  it('los archivos de higestio.com no llevan cabecera de robots', async () => {
    for (const ruta of ['/marca/og-1200x630.png', '/robots.txt', '/assets/index-abc.js']) {
      const res = await pedir('higestio.com', ruta)
      expect(res.status, ruta).toBe(200)
      expect(res.headers['x-robots-tag'], ruta).toBeUndefined()
    }
    expect((await pedir('higestio.com', '/marca/og-1200x630.png')).headers['cache-control']).toBe('public, max-age=604800')
    expect((await pedir('higestio.com', '/robots.txt')).headers['cache-control']).toBe('public, max-age=3600')
  })

  it('la animación de la portada sale tal cual, con su .html y con su propia política', async () => {
    const res = await pedir('higestio.com', '/un-dia-con-higestio.html')
    expect(res.status).toBe(200)
    expect(res.cuerpo).toBe(UN_DIA)
    expect(res.headers['cache-control']).toBe('no-cache')
    const huella = createHash('sha256').update('window.dia = 1', 'utf8').digest('base64')
    const csp = res.headers['content-security-policy']
    expect(csp).toContain(`'sha256-${huella}'`)
    expect(csp).toContain("font-src 'self' data:")
    expect(csp).toMatch(/connect-src [^;]* data:(;|$)/)
    expect(csp).toContain("frame-ancestors 'none'")
    expect(csp.split('; ').find((d) => d.startsWith('script-src'))).not.toContain('unsafe-inline')
    // El resto del sitio sigue sin su huella y sin letras data:.
    const portada = (await pedir('higestio.com', '/')).headers['content-security-policy']
    expect(portada).not.toContain(huella)
    expect(portada).toContain("font-src 'self';")
    expect(portada).not.toMatch(/connect-src [^;]*data:/)
  })

  it('una planilla gratis se baja como Excel, al lado de su página, y no la tapa la página', async () => {
    const res = await pedir('higestio.com', '/herramientas/cuadre-de-caja-diario.xlsx')
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
    expect(res.cuerpo).toBe('PK planilla')
    // La página de al lado sigue siendo la página.
    const pagina = await pedir('higestio.com', '/herramientas/cuadre-de-caja-diario')
    expect(pagina.status).toBe(200)
    expect(pagina.headers['content-type']).toMatch(/^text\/html/)
    // Una que no existe es 404, no la portada.
    expect((await pedir('higestio.com', '/herramientas/no-existe.xlsx')).status).toBe(404)
  })

  for (const ruta of Object.keys(PAGINAS)) {
    it(`${ruta} en higestio.com sale con su cabeza, sin noindex y sin guardarse sin preguntar`, async () => {
      const res = await pedir('higestio.com', ruta)
      expect(res.status).toBe(200)
      expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
      expect(res.headers['cache-control']).toBe('no-cache')
      expect(res.headers['x-robots-tag']).toBeUndefined()
      expect(res.headers['content-security-policy']).toContain("frame-ancestors 'none'")
      expect(res.cuerpo).toContain(cabezaHtml(ruta))
      expect(res.cuerpo).not.toContain('<title>HiGestio</title>')
      expect(res.cuerpo).toContain('<div id="root"></div>')
    })
  }

  it('la cabeza llega igual con el host en mayúsculas, con puerto o con el punto final', async () => {
    for (const host of ['HiGestio.com', 'higestio.com:443', 'higestio.com.']) {
      expect((await pedir(host, '/')).cuerpo, host).toContain(`<title>${PAGINAS['/'].titulo}</title>`)
    }
  })

  it('a una petición HEAD le contesta lo mismo, sin cuerpo', async () => {
    const res = await pedir('higestio.com', '/', 'HEAD')
    expect(res.status).toBe(200)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(Number(res.headers['content-length'])).toBeGreaterThan(CASCARON.length)
    expect(res.cuerpo).toBe('')
  })
})

/**
 * LAS PÁGINAS PRERENDERIZADAS: la portada, los términos y la privacidad llegan
 * con el texto dibujado, solo a higestio.com, y solo si son del mismo build.
 */
describe('el servidor con las páginas prerenderizadas', () => {
  let raiz
  let prerender
  let servidor
  let puerto
  const SCRIPT = "try{document.documentElement.classList.add('con-js')}catch(e){}"
  const ENTRADA = '<script type="module" crossorigin src="/assets/index-abc.js"></script>'
  const CASCARON = `<!doctype html><html lang="es-CL"><head><meta charset="UTF-8" /><script>${SCRIPT}</script><title>HiGestio</title>${ENTRADA}</head><body><div id="root"></div></body></html>`
  const INICIO = `<!doctype html><html lang="es-CL" class="vitrina"><head><script>${SCRIPT}</script>${ENTRADA}</head><body><div id="root" data-prerender="/"><!--$--><h1>Todo tu negocio, sin el cuaderno al lado.</h1><!--/$--></div></body></html>`

  beforeAll(async () => {
    raiz = mkdtempSync(join(tmpdir(), 'higestio-dist-')) + '/'
    prerender = mkdtempSync(join(tmpdir(), 'higestio-prerender-')) + '/'
    mkdirSync(join(raiz, 'assets'))
    mkdirSync(join(raiz, '.vite'))
    writeFileSync(join(raiz, 'index.html'), CASCARON)
    writeFileSync(join(raiz, 'assets', 'index-abc.js'), 'export {}')
    writeFileSync(join(raiz, '.vite', 'manifest.json'), '{}')
    writeFileSync(join(prerender, 'inicio.html'), INICIO)
    // Los términos de un build anterior: piden un script que ya no existe.
    writeFileSync(join(prerender, 'terminos.html'), INICIO.replace('index-abc.js', 'index-viejo.js'))
    servidor = crearServidor({ raiz, apiUrl: 'https://api.ejemplo.cl/api', prerender })
    await new Promise((listo) => servidor.listen(0, '127.0.0.1', listo))
    puerto = servidor.address().port
  })

  afterAll(async () => {
    await new Promise((listo) => servidor.close(listo))
    rmSync(raiz, { recursive: true, force: true })
    rmSync(prerender, { recursive: true, force: true })
  })

  function pedir(host, ruta) {
    return new Promise((listo, falla) => {
      request({ host: '127.0.0.1', port: puerto, path: ruta, headers: { host } }, (respuesta) => {
        let cuerpo = ''
        respuesta.setEncoding('utf8')
        respuesta.on('data', (trozo) => (cuerpo += trozo))
        respuesta.on('end', () => listo({ status: respuesta.statusCode, headers: respuesta.headers, cuerpo }))
      })
        .on('error', falla)
        .end()
    })
  }

  it('la portada de higestio.com sale prerenderizada, sin guardarse sin preguntar', async () => {
    const res = await pedir('higestio.com', '/')
    expect(res.status).toBe(200)
    expect(res.cuerpo).toBe(INICIO)
    expect(res.headers['content-type']).toBe('text/html; charset=utf-8')
    expect(res.headers['cache-control']).toBe('no-cache')
    expect(res.headers['x-robots-tag']).toBeUndefined()
  })

  it('la política de contenido deja pasar el script en línea que traen las prerenderizadas', async () => {
    const huella = createHash('sha256').update(SCRIPT).digest('base64')
    expect((await pedir('higestio.com', '/')).headers['content-security-policy']).toContain(`'sha256-${huella}'`)
  })

  it('una prerenderizada de otro build no se sirve: sale el cascarón con su cabeza', async () => {
    const res = await pedir('higestio.com', '/terminos')
    expect(res.cuerpo).toContain(cabezaHtml('/terminos'))
    expect(res.cuerpo).toContain('<div id="root"></div>')
    expect(res.cuerpo).not.toContain('index-viejo.js')
  })

  it('sin su archivo, la privacidad y la consulta de boletas salen con el cascarón y su cabeza', async () => {
    for (const ruta of ['/privacidad', '/boleta']) {
      const res = await pedir('higestio.com', ruta)
      expect(res.cuerpo, ruta).toContain(cabezaHtml(ruta))
      expect(res.cuerpo, ruta).toContain('<div id="root"></div>')
    }
  })

  it('a los subdominios y a la app no les llega la vitrina dibujada', async () => {
    for (const host of ['minegocio.higestio.com', 'app.higestio.com', 'www.higestio.com']) {
      const res = await pedir(host, '/')
      expect(res.cuerpo, host).not.toContain('data-prerender')
    }
    expect((await pedir('minegocio.higestio.com', '/')).cuerpo).toBe(CASCARON)
  })

  it('el manifest de Vite y todo lo que empieza con punto sigue siendo 404, aunque esté en dist', async () => {
    expect((await pedir('higestio.com', '/.vite/manifest.json')).status).toBe(404)
  })
})
