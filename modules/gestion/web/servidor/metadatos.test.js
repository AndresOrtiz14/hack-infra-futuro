import { describe, expect, it } from 'vitest'
import {
  IMAGEN_PARA_COMPARTIR,
  ORIGEN_CANONICO,
  PAGINAS,
  PAGINAS_PRERENDERIZADAS,
  rutasDelGrupo,
  TITULO_DEL_CASCARON_HTML,
  cabezaHtml,
  cascaronConCabeza,
  escaparHtml,
  jsonLdDeLaPortada,
  scriptJsonLd,
} from './metadatos.js'
import { HOST_CANONICO, RUTAS_INDEXABLES } from './indexacion.js'
import { DIAS_DE_PRUEBA, PLANES_DE_LA_VITRINA, precioChileno } from '../src/lib/landing.ts'
import { PRECIO_DEL_RESTAURANT } from '../src/lib/restaurantes.ts'
import { PROVEEDOR } from '../src/lib/textos-legales.ts'
import { CORREO_DE_SOPORTE } from '../src/lib/soporte.ts'

const RUTAS = Object.keys(PAGINAS)

/** El valor de una etiqueta de la cabeza. */
function atributo(html, selector) {
  const encontrada = new RegExp(`<meta ${selector} content="([^"]*)">`).exec(html)
  return encontrada ? encontrada[1] : null
}

describe('PAGINAS', () => {
  it('son exactamente las rutas públicas que se indexan', () => {
    expect(RUTAS.slice(0, 6)).toEqual(['/', '/terminos', '/privacidad', '/empresas', '/descargar', '/boleta'])
    expect(new Set(RUTAS)).toEqual(RUTAS_INDEXABLES)
    // Se mudó a /sistema-para-restaurantes el 24-11-2026, con un 301.
    expect(RUTAS).not.toContain('/restaurantes')
    expect(RUTAS).toContain('/sistema-para-restaurantes')
  })

  it('cada página de contenido es de un grupo conocido y tiene su nombre corto', () => {
    for (const ruta of RUTAS.filter((r) => PAGINAS[r].grupo !== undefined)) {
      expect(['rubros', 'funciones', 'guias', 'herramientas'], ruta).toContain(PAGINAS[ruta].grupo)
      expect(PAGINAS[ruta].nombre, ruta).toMatch(/^\S/)
    }
    for (const ruta of rutasDelGrupo('guias')) expect(ruta).toMatch(/^\/guias\/[a-z0-9-]+$/)
    for (const ruta of rutasDelGrupo('herramientas')) expect(ruta).toMatch(/^\/herramientas\/[a-z0-9-]+$/)
    // Cada grupo con carpeta tiene su índice, que es el que lleva las migas.
    expect(RUTAS).toContain('/guias')
    expect(RUTAS).toContain('/herramientas')
  })

  it('cada página persigue su propia búsqueda: no hay dos títulos iguales', () => {
    const titulos = RUTAS.map((r) => PAGINAS[r].titulo)
    expect(new Set(titulos).size).toBe(titulos.length)
  })

  it('solo la portada pelea "software de gestión para pymes": dos páginas nuestras se repartirían la búsqueda', () => {
    for (const ruta of RUTAS.filter((r) => r !== '/')) expect(PAGINAS[ruta].titulo, ruta).not.toMatch(/software de gestión/i)
  })

  it('las del restaurant no prometen boleta ni SII: ahí la boleta sigue simulada hasta certificarla', () => {
    for (const ruta of ['/sistema-para-restaurantes', '/sistema-para-cafeteria']) {
      expect(Object.values(PAGINAS[ruta]).join(' '), ruta).not.toMatch(/boleta|factura|\bSII\b/i)
    }
  })

  // UN SOLO PLAN (08-11-2026; la vitrina SEO se puso al día el 25-11-2026).
  // Hasta entonces /precios nombraba Inicio a $39.990 y Pyme a $59.990. Ahora
  // dice el plan único, por mes y por año.
  it('los precios de /precios son los que cobra el sistema', () => {
    for (const plan of PLANES_DE_LA_VITRINA) {
      expect(PAGINAS['/precios'].descripcion).toContain(precioChileno(plan.precio))
      expect(PAGINAS['/precios'].descripcion).toContain(precioChileno(plan.precioAnual))
    }
    if (PRECIO_DEL_RESTAURANT !== null) expect(PAGINAS['/precios'].descripcion).toContain(precioChileno(PRECIO_DEL_RESTAURANT))
    if (PRECIO_DEL_RESTAURANT !== null) expect(PAGINAS['/sistema-para-cafeteria'].descripcion).toContain(precioChileno(PRECIO_DEL_RESTAURANT))
  })

  it('ninguna página nombra el plan Pyme ni el plan Inicio, ni el precio que tenía Pyme', () => {
    // "Hasta 4 locales con el plan Pyme" era el tope de un plan que ya no se
    // vende: con el plan único, cada sucursal se suma como adicional. "Pyme"
    // como palabra sí va: "software de gestión para pymes" es la búsqueda de
    // la portada.
    for (const [ruta, pagina] of Object.entries(PAGINAS)) {
      const texto = [pagina.titulo, pagina.ogTitulo, pagina.descripcion].join(' ')
      expect(texto, ruta).not.toMatch(/plan (pyme|inicio)\b|\bInicio y Pyme\b/i)
      expect(texto, ruta).not.toMatch(/\bPyme\b/)
      expect(texto, ruta).not.toMatch(/59\.990|599\.900|hasta 4 locales/i)
    }
  })

  it('cada título cabe en lo que muestra Google: 65 caracteres o menos', () => {
    for (const ruta of RUTAS) expect(PAGINAS[ruta].titulo.length, ruta).toBeLessThanOrEqual(65)
  })

  it('cada descripción tiene entre 110 y 160 caracteres', () => {
    for (const ruta of RUTAS) {
      const largo = PAGINAS[ruta].descripcion.length
      expect(largo, ruta).toBeGreaterThanOrEqual(110)
      expect(largo, ruta).toBeLessThanOrEqual(160)
    }
  })

  it('cada título termina en la marca, y el de compartir no la repite', () => {
    for (const ruta of RUTAS) {
      expect(PAGINAS[ruta].titulo, ruta).toMatch(/ \| HiGestio$/)
      expect(PAGINAS[ruta].ogTitulo, ruta).not.toMatch(/\| HiGestio/)
    }
  })

  it('el título de la portada lleva lo que se busca: software de gestión para pymes, con la boleta al SII', () => {
    // Desde el 24-11-2026 HiGestio se presenta como software de gestión
    // integral para pymes. "Boleta electrónica" pasó a las páginas que la
    // persiguen: el punto de venta y la boleta y factura electrónica.
    expect(PAGINAS['/'].titulo).toMatch(/software de gestión para pymes/i)
    expect(PAGINAS['/'].titulo).toMatch(/\bSII\b/)
    expect(PAGINAS['/punto-de-venta'].titulo).toMatch(/boleta electrónica/)
    expect(PAGINAS['/boleta-y-factura-electronica'].titulo).toMatch(/boleta y factura electrónica/)
  })

  it('los días de prueba son los de la vitrina', () => {
    expect(PAGINAS['/'].descripcion).toContain(`${DIAS_DE_PRUEBA} días gratis`)
    expect(PAGINAS['/terminos'].descripcion).toContain(`${DIAS_DE_PRUEBA} días`)
  })

  const TEXTOS = RUTAS.flatMap((ruta) => Object.values(PAGINAS[ruta]))

  it('sin guiones largos ni rayas', () => {
    expect(TEXTOS.filter((t) => /[—–]|\s-\s/.test(t))).toEqual([])
  })

  it('en tuteo chileno, sin voseo', () => {
    // Los bordes van por letra y no con `\b`, que no reconoce la tilde.
    const VOSEO =
      /(?<!\p{L})(tenés|podés|querés|sabés|hacés|cobrás|vendés|pagás|buscá|escaneá|pegá|consultá|mirá|entrá|probá|cargá|usá|elegí|sos|vos)(?!\p{L})/iu
    expect(TEXTOS.filter((t) => VOSEO.test(t))).toEqual([])
  })

  it('sin emojis', () => {
    expect(TEXTOS.filter((t) => /\p{Extended_Pictographic}/u.test(t))).toEqual([])
  })
})

describe('cabezaHtml', () => {
  it('el canonical y og:url son absolutos, en el host que se indexa', () => {
    expect(ORIGEN_CANONICO).toBe(`https://${HOST_CANONICO}`)
    for (const ruta of RUTAS) {
      const html = cabezaHtml(ruta)
      expect(html, ruta).toContain(`<link rel="canonical" href="https://higestio.com${ruta}">`)
      expect(atributo(html, 'property="og:url"'), ruta).toBe(`https://higestio.com${ruta}`)
    }
  })

  it('trae el título, la descripción, Open Graph y la tarjeta grande con la imagen de 1200x630', () => {
    const html = cabezaHtml('/')
    const pagina = PAGINAS['/']
    expect(html).toContain(`<title>${pagina.titulo}</title>`)
    expect(atributo(html, 'name="description"')).toBe(pagina.descripcion)
    expect(atributo(html, 'property="og:type"')).toBe('website')
    expect(atributo(html, 'property="og:site_name"')).toBe('HiGestio')
    expect(atributo(html, 'property="og:locale"')).toBe('es_CL')
    expect(atributo(html, 'property="og:title"')).toBe(pagina.ogTitulo)
    expect(atributo(html, 'property="og:description"')).toBe(pagina.descripcion)
    expect(atributo(html, 'property="og:image"')).toBe('https://higestio.com/marca/og-1200x630.png')
    expect(atributo(html, 'property="og:image:width"')).toBe('1200')
    expect(atributo(html, 'property="og:image:height"')).toBe('630')
    expect(atributo(html, 'property="og:image:alt"')).toBe('Logo de HiGestio')
    expect(atributo(html, 'name="twitter:card"')).toBe('summary_large_image')
    expect(atributo(html, 'name="twitter:title"')).toBe(pagina.ogTitulo)
    expect(atributo(html, 'name="twitter:description"')).toBe(pagina.descripcion)
    expect(atributo(html, 'name="twitter:image"')).toBe(IMAGEN_PARA_COMPARTIR)
    expect(html.match(/<title>/g)).toHaveLength(1)
  })

  it('una ruta sin cabeza es un error, no una página sin título', () => {
    expect(() => cabezaHtml('/login')).toThrow()
    expect(() => cabezaHtml('constructor')).toThrow()
  })

  it('escapa comillas, ángulos y ampersand', () => {
    expect(escaparHtml('a "b" <c> & d')).toBe('a &quot;b&quot; &lt;c&gt; &amp; d')
    // Ningún valor de la tabla puede cerrar el atributo antes de tiempo.
    for (const ruta of RUTAS) {
      for (const [, valor] of cabezaHtml(ruta).matchAll(/content="([^"]*)"/g)) expect(valor).not.toMatch(/[<>]/)
    }
  })
})

describe('cascaronConCabeza', () => {
  const cascaron = `<!doctype html><html lang="es-CL"><head><meta charset="UTF-8" />${TITULO_DEL_CASCARON_HTML}</head><body><div id="root"></div></body></html>`

  it('cambia el título del cascarón por la cabeza de la página, y nada más', () => {
    const html = cascaronConCabeza(cascaron, '/terminos')
    expect(html).not.toContain(TITULO_DEL_CASCARON_HTML)
    expect(html).toContain(cabezaHtml('/terminos'))
    expect(html.replace(cabezaHtml('/terminos'), TITULO_DEL_CASCARON_HTML)).toBe(cascaron)
  })

  it('si el cascarón no trae el título de siempre, no inventa nada', () => {
    expect(cascaronConCabeza('<html><head><title>Otro</title></head></html>', '/')).toBeNull()
  })
})

describe('PAGINAS_PRERENDERIZADAS', () => {
  it('son todas las páginas de la tabla menos la consulta de boletas, cada una con su archivo', () => {
    expect(Object.keys(PAGINAS_PRERENDERIZADAS)).toEqual(RUTAS.filter((r) => r !== '/boleta'))
    for (const [ruta, archivo] of Object.entries(PAGINAS_PRERENDERIZADAS)) {
      expect(archivo, ruta).toMatch(/^[a-z0-9-]+\.html$/)
    }
    expect(PAGINAS_PRERENDERIZADAS['/']).toBe('inicio.html')
    expect(PAGINAS_PRERENDERIZADAS['/guias/anular-boleta-electronica']).toBe('guias-anular-boleta-electronica.html')
    const archivos = Object.values(PAGINAS_PRERENDERIZADAS)
    expect(new Set(archivos).size).toBe(archivos.length)
  })
})

describe('los datos estructurados de la portada', () => {
  const datos = jsonLdDeLaPortada({ planes: PLANES_DE_LA_VITRINA, proveedor: PROVEEDOR, correo: CORREO_DE_SOPORTE })
  const nodo = (tipo) => datos['@graph'].find((n) => n['@type'] === tipo)

  it('es un solo grafo con la organización, el sitio y la aplicación', () => {
    expect(datos['@context']).toBe('https://schema.org')
    expect(datos['@graph'].map((n) => n['@type'])).toEqual(['Organization', 'WebSite', 'SoftwareApplication'])
  })

  it('la organización es la de los términos: razón social, RUT, correo y Tomé, no Concepción', () => {
    const org = nodo('Organization')
    expect(org['@id']).toBe('https://higestio.com/#organizacion')
    expect(org.name).toBe('HiGestio')
    expect(org.legalName).toBe(PROVEEDOR.razonSocial)
    expect(org.taxID).toBe(PROVEEDOR.rut)
    expect(org.email).toBe(CORREO_DE_SOPORTE)
    expect(org.logo).toBe('https://higestio.com/marca/logo-cuadrado-azul.png')
    expect(org.address).toEqual({
      '@type': 'PostalAddress',
      addressLocality: 'Tomé',
      addressRegion: 'Región del Biobío',
      addressCountry: 'CL',
    })
    expect(org.sameAs).toEqual(['https://www.linkedin.com/company/higestio'])
  })

  it('el sitio y la aplicación apuntan a la organización', () => {
    expect(nodo('WebSite')).toMatchObject({
      name: 'HiGestio',
      alternateName: 'Hi Gestio',
      url: 'https://higestio.com/',
      inLanguage: 'es-CL',
      publisher: { '@id': 'https://higestio.com/#organizacion' },
    })
    expect(nodo('SoftwareApplication')).toMatchObject({
      applicationCategory: 'BusinessApplication',
      operatingSystem: 'Web',
      publisher: { '@id': 'https://higestio.com/#organizacion' },
    })
  })

  it('los precios son los de la vitrina, en pesos, con IVA, por mes y por año', () => {
    const todas = nodo('SoftwareApplication').offers
    const unidad = (o) => o.priceSpecification.referenceQuantity.unitCode
    const ofertas = todas.filter((o) => unidad(o) === 'MON')
    const anuales = todas.filter((o) => unidad(o) === 'ANN')
    expect(ofertas.map((o) => [o.name, o.price])).toEqual(PLANES_DE_LA_VITRINA.map((p) => [`Plan ${p.nombre}`, p.precio]))
    expect(ofertas.map((o) => o.price)).toEqual([39990])
    expect(anuales.map((o) => [o.name, o.price])).toEqual([['Plan HiGestio anual', 399900]])
    expect(todas).toHaveLength(ofertas.length + anuales.length)
    for (const oferta of anuales) {
      expect(oferta.priceSpecification).toMatchObject({ price: oferta.price, valueAddedTaxIncluded: true })
    }
    for (const oferta of ofertas) {
      expect(oferta.priceCurrency).toBe('CLP')
      expect(oferta.url).toBe('https://higestio.com/#precios')
      expect(oferta.priceSpecification).toEqual({
        '@type': 'UnitPriceSpecification',
        price: oferta.price,
        priceCurrency: 'CLP',
        valueAddedTaxIncluded: true,
        referenceQuantity: { '@type': 'QuantitativeValue', value: 1, unitCode: 'MON' },
      })
    }
  })

  it('no inventa reseñas ni preguntas: nada de aggregateRating, review, FAQPage ni HowTo', () => {
    const json = JSON.stringify(datos)
    for (const prohibido of ['aggregateRating', 'review', 'Review', 'FAQPage', 'HowTo']) expect(json).not.toContain(prohibido)
  })

  it('el bloque es JSON válido y ningún "<" puede cerrar la etiqueta', () => {
    const bloque = scriptJsonLd({ ...datos, prueba: '</script><script>alert(1)</script>' })
    const [, contenido] = /^<script type="application\/ld\+json">(.*)<\/script>$/s.exec(bloque)
    expect(contenido).not.toContain('<')
    expect(JSON.parse(contenido).prueba).toBe('</script><script>alert(1)</script>')
    expect(JSON.parse(scriptJsonLd(datos).slice(35, -9))).toEqual(datos)
  })
})
