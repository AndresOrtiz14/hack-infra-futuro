import { describe, expect, it } from 'vitest'
import { armarPagina } from './prerender.mjs'
import { PAGINAS_PRERENDERIZADAS, cabezaHtml } from '../servidor/metadatos.js'

/**
 * CÓMO SE ARMA CADA PÁGINA PRERENDERIZADA, con un dist de mentira: el
 * cascarón, el manifest de Vite y una función que dibuja.
 */
const SCRIPT = "try{document.documentElement.classList.add('con-js')}catch(e){}"
const INDEX = `<!doctype html>
<html lang="es-CL">
  <head>
    <meta charset="UTF-8" />
    <script>${SCRIPT}</script>
    <title>HiGestio</title>
    <script type="module" crossorigin src="/assets/index-abc.js"></script>
    <link rel="modulepreload" crossorigin href="/assets/jsx-runtime-abc.js">
    <link rel="stylesheet" crossorigin href="/assets/index-abc.css">
  </head>
  <body>
    <div id="root"></div>
  </body>
</html>
`
const MANIFEST = {
  'index.html': { file: 'assets/index-abc.js', imports: ['_jsx-runtime-abc.js'], css: ['assets/index-abc.css'] },
  '_jsx-runtime-abc.js': { file: 'assets/jsx-runtime-abc.js' },
  '_textos-legales-abc.js': { file: 'assets/textos-legales-abc.js' },
  '_PaginaLegal-abc.js': { file: 'assets/PaginaLegal-abc.js', imports: ['_jsx-runtime-abc.js'] },
  'src/pages/Landing.tsx': { file: 'assets/Landing-abc.js', imports: ['_jsx-runtime-abc.js', 'index.html', '_textos-legales-abc.js'] },
  'src/pages/Terminos.tsx': { file: 'assets/Terminos-abc.js', imports: ['_textos-legales-abc.js', '_PaginaLegal-abc.js'] },
  'src/pages/Privacidad.tsx': { file: 'assets/Privacidad-abc.js', imports: ['_PaginaLegal-abc.js'] },
  'src/pages/Empresas.tsx': { file: 'assets/Empresas-abc.js', imports: ['_jsx-runtime-abc.js', '_textos-legales-abc.js'] },
  'src/pages/Restaurantes.tsx': { file: 'assets/Restaurantes-abc.js', imports: ['_jsx-runtime-abc.js', '_textos-legales-abc.js'] },
  'src/pages/Descargar.tsx': { file: 'assets/Descargar-abc.js', imports: ['_jsx-runtime-abc.js', '_textos-legales-abc.js'] },
  'src/pages/PaginasDeLaVitrina.tsx': { file: 'assets/PaginasDeLaVitrina-abc.js', imports: ['_jsx-runtime-abc.js'] },
  'src/pages/PaginasDeRubro.tsx': { file: 'assets/PaginasDeRubro-abc.js', imports: ['_jsx-runtime-abc.js'] },
  'src/pages/PaginasDeFuncion.tsx': { file: 'assets/PaginasDeFuncion-abc.js', imports: ['_jsx-runtime-abc.js'] },
  'src/pages/PaginasDeGuia.tsx': { file: 'assets/PaginasDeGuia-abc.js', imports: ['_jsx-runtime-abc.js'] },
  'src/pages/PaginasDeHerramienta.tsx': { file: 'assets/PaginasDeHerramienta-abc.js', imports: ['_jsx-runtime-abc.js'] },
}
const DATOS = {
  planes: [{ nombre: 'HiGestio', precio: 39990 }],
  proveedor: { razonSocial: 'GESTIO SpA', rut: '78.467.868-7', domicilio: 'Tomé, Región del Biobío' },
  correo: 'contacto@higestio.com',
}
const dibujar = (ruta) =>
  `<link rel="preload" as="image" href="/marca/logo-barra.png"/><!--$--><main><h1>Página ${ruta}</h1><a href="mailto:contacto@higestio.com">contacto@higestio.com</a></main><!--/$-->`

const armar = (ruta, cambios = {}) =>
  armarPagina({ index: INDEX, manifest: MANIFEST, render: dibujar, datos: DATOS, ruta, ...cambios })

describe('armarPagina', () => {
  it('pone la cabeza de la página en vez del título del cascarón', () => {
    const html = armar('/terminos')
    expect(html).toContain(cabezaHtml('/terminos'))
    expect(html).not.toContain('<title>HiGestio</title>')
  })

  it('mete lo dibujado en #root, con la ruta, y protegido de la ofuscación de correos de Cloudflare', () => {
    expect(armar('/')).toContain(
      '<div id="root" data-prerender="/"><!--email_off--><!--$--><main><h1>Página /</h1><a href="mailto:contacto@higestio.com">contacto@higestio.com</a></main><!--/$--><!--/email_off--></div>',
    )
  })

  it('sube a la cabeza los avisos de imágenes que React escribe antes del contenido', () => {
    const html = armar('/')
    const cabeza = html.slice(0, html.indexOf('</head>'))
    expect(cabeza).toContain('<link rel="preload" as="image" href="/marca/logo-barra.png"/>')
    expect(html.slice(html.indexOf('<body>'))).not.toContain('rel="preload"')
  })

  it('pide de antemano el trozo de la página y lo que importa, sin repetir lo que index.html ya pide', () => {
    const portada = armar('/')
    expect(portada).toContain('<link rel="modulepreload" crossorigin href="/assets/Landing-abc.js">')
    expect(portada).toContain('<link rel="modulepreload" crossorigin href="/assets/textos-legales-abc.js">')
    expect(portada.split('/assets/jsx-runtime-abc.js')).toHaveLength(2)
    expect(portada.split('/assets/index-abc.js')).toHaveLength(2)

    const terminos = armar('/terminos')
    expect(terminos).toContain('href="/assets/Terminos-abc.js"')
    expect(terminos).toContain('href="/assets/PaginaLegal-abc.js"')
    expect(terminos).not.toContain('Landing-abc.js')
  })

  it('le pone a <html> la clase que la página se pone al montarse', () => {
    for (const ruta of Object.keys(PAGINAS_PRERENDERIZADAS)) expect(armar(ruta), ruta).toContain('<html lang="es-CL" class="vitrina">')
  })

  it('cada página de contenido pide de antemano el trozo de su grupo', () => {
    expect(armar('/sistema-para-botilleria')).toContain('href="/assets/PaginasDeRubro-abc.js"')
    expect(armar('/punto-de-venta')).toContain('href="/assets/PaginasDeFuncion-abc.js"')
    expect(armar('/guias/anular-boleta-electronica')).toContain('href="/assets/PaginasDeGuia-abc.js"')
    expect(armar('/herramientas/cuaderno-de-fiados')).toContain('href="/assets/PaginasDeHerramienta-abc.js"')
    expect(armar('/herramientas')).toContain('href="/assets/PaginasDeLaVitrina-abc.js"')
    expect(armar('/precios')).toContain('href="/assets/PaginasDeLaVitrina-abc.js"')
  })

  it('los datos estructurados van solo en la portada, protegidos de la ofuscación de correos', () => {
    expect(armar('/')).toMatch(/<!--email_off--><script type="application\/ld\+json">\{"@context":"https:\/\/schema.org".*<\/script><!--\/email_off-->/)
    expect(armar('/terminos')).not.toContain('application/ld+json')
    expect(armar('/privacidad')).not.toContain('application/ld+json')
  })

  it('falla si lo dibujado no viene dentro del Suspense de PaginaPublica: no calzaría al hidratar', () => {
    expect(() => armar('/', { render: () => '<main>sin suspense</main>' })).toThrow(/Suspense/)
  })

  it('falla si el cascarón no trae lo que hay que reemplazar', () => {
    expect(() => armar('/', { index: INDEX.replace('<title>HiGestio</title>', '<title>Otro</title>') })).toThrow()
    expect(() => armar('/', { index: INDEX.replace('<div id="root"></div>', '<div id="app"></div>') })).toThrow()
    expect(() => armar('/', { index: INDEX.replace('<html lang="es-CL">', '<html lang="es">') })).toThrow()
  })

  it('falla si una página no está en el manifest', () => {
    const { ['src/pages/Privacidad.tsx']: _, ...sinPrivacidad } = MANIFEST
    expect(() => armar('/privacidad', { manifest: sinPrivacidad })).toThrow(/manifest/)
  })
})
