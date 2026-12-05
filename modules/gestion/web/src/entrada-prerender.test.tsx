import { describe, expect, it } from 'vitest'
import { CORREO_DE_SOPORTE, PLANES_DE_LA_VITRINA, PROVEEDOR, RUTAS_PRERENDERIZADAS, render } from './entrada-prerender'
import { PLANES_DE_LA_VITRINA as PLANES_DE_LA_LIB } from './lib/landing'
import { ADICIONALES_DEL_PLAN, precioChileno } from './lib/landing'
import { PAGINAS, PAGINAS_PRERENDERIZADAS, rutasDelGrupo } from '../servidor/metadatos.js'
import { PLANILLAS_GRATIS, nombreDelArchivo, planillaDeLaPagina } from './lib/vitrina/planillas'

/**
 * LO QUE LEEN GOOGLE, WHATSAPP Y LOS BUSCADORES DE IA SIN EJECUTAR NADA: el
 * HTML que `scripts/prerender.mjs` mete en cada página.
 */

/** El HTML sin los comentarios vacíos con que React separa los textos. */
const limpio = (ruta: string) => render(ruta).replace(/<!-- -->/g, '')

describe('render', () => {
  it('dibuja las mismas páginas que el servidor sirve prerenderizadas', () => {
    expect(RUTAS_PRERENDERIZADAS).toEqual(Object.keys(PAGINAS_PRERENDERIZADAS))
  })

  it('la portada trae el titular, el precio del plan y las preguntas frecuentes', () => {
    const html = limpio('/')
    expect(html).toMatch(/<h1[^>]*>\s*El software de gestión integral para tu pyme\.\s*<\/h1>/)
    expect(html).toContain('$39.990')
    expect(html).toContain('$399.900')
    expect(html).not.toContain('$59.990')
    for (const plan of PLANES_DE_LA_VITRINA) expect(html).toContain(precioChileno(plan.precio))
    const preguntas = /<section id="preguntas"[^>]*>(.*?)<\/section>/s.exec(html)?.[1] ?? ''
    expect(preguntas).toContain('Preguntas frecuentes.')
    expect([...preguntas.matchAll(/<h3[^>]*>¿[^<]+\?<\/h3>/g)].length).toBeGreaterThanOrEqual(7)
  })

  it('los términos y la privacidad traen su título y su texto', () => {
    expect(limpio('/terminos')).toMatch(/<h1[^>]*>Términos y condiciones<\/h1>/)
    expect(limpio('/terminos')).toContain(PROVEEDOR.razonSocial)
    expect(limpio('/privacidad')).toMatch(/<h1[^>]*>Política de privacidad<\/h1>/)
  })

  it('la página para restaurantes trae su titular, todo lo que trae y las preguntas', () => {
    const html = limpio('/sistema-para-restaurantes')
    expect(html).toMatch(/<h1[^>]*>Tu restaurant, de la primera mesa al cierre de caja\.<\/h1>/)
    expect(html).toContain('Todo lo que trae.')
    expect([...html.matchAll(/<h3[^>]*>¿[^<]+\?<\/h3>/g)].length).toBeGreaterThanOrEqual(6)
  })

  it('la página para descargar la caja trae su titular, el botón de Windows y los tres pasos', () => {
    const html = limpio('/descargar')
    expect(html).toMatch(/<h1[^>]*>La caja, instalada en tu computador\.<\/h1>/)
    expect(html).toContain('href="https://github.com/HiGestioSaaS/higestio-caja/releases/latest/download/HiGestio-Caja.exe"')
    expect(html).toContain('Descargar para Windows')
    expect([...html.matchAll(/<li[\s>]/g)]).toHaveLength(3)
  })

  it('la página para empresas trae su titular, la ficha con el RUT y las preguntas', () => {
    const html = limpio('/empresas')
    expect(html).toMatch(/<h1[^>]*>Software, integración tributaria y sistemas de gestión para organizaciones\.<\/h1>/)
    expect(html).toContain(`RUT ${PROVEEDOR.rut}`)
    expect([...html.matchAll(/<h3[^>]*>¿[^<]+\?<\/h3>/g)].length).toBeGreaterThanOrEqual(6)
  })

  it('cada página de contenido trae su titular, sus migas con datos para Google y sus preguntas (24-11-2026)', () => {
    for (const ruta of Object.keys(PAGINAS).filter((r) => PAGINAS[r].grupo !== undefined)) {
      const html = limpio(ruta)
      expect(html, ruta).toMatch(/<h1[^>]*>[^<]+<\/h1>/)
      expect(html, ruta).toContain('itemType="https://schema.org/BreadcrumbList"')
      expect(html, ruta).toContain(`>${PAGINAS[ruta].nombre}</span>`)
      expect([...html.matchAll(/<h3[^>]*>¿[^<]+\?<\/h3>/g)].length, ruta).toBeGreaterThanOrEqual(3)
    }
  })

  it('los índices, los precios, los convenios y quiénes somos traen su titular', () => {
    expect(limpio('/rubros')).toMatch(/<h1[^>]*>Un sistema de gestión hecho para tu rubro\.<\/h1>/)
    expect(limpio('/producto')).toMatch(/<h1[^>]*>Todo lo que trae HiGestio\.<\/h1>/)
    expect(limpio('/guias')).toMatch(/<h1[^>]*>Guías del SII para el comercio\.<\/h1>/)
    expect(limpio('/herramientas')).toMatch(/<h1[^>]*>Planillas gratis para tu negocio\.<\/h1>/)
    // /precios lleva la misma lista que la portada, de titular. Con el plan
    // único (25-11-2026) la lista es el diseño de un solo plan, y su titular
    // dejó de ser "El precio, a la vista.". Trae el mes, el año y los
    // adicionales, y ya no el precio que tenía Pyme.
    expect(limpio('/precios')).toMatch(/<h1[^>]*>Un solo plan, con todo\.<\/h1>/)
    for (const plan of PLANES_DE_LA_VITRINA) {
      expect(limpio('/precios')).toContain(precioChileno(plan.precio))
      expect(limpio('/precios')).toContain(precioChileno(plan.precioAnual))
    }
    for (const { precio } of ADICIONALES_DEL_PLAN) expect(limpio('/precios')).toContain(precioChileno(precio))
    expect(limpio('/precios')).not.toContain('$59.990')
    expect(limpio('/convenios')).toMatch(/<h1[^>]*>Convenios para incubadoras, universidades y gremios\.<\/h1>/)
    expect(limpio('/quienes-somos')).toContain(PROVEEDOR.rut)
  })

  it('cada herramienta trae el enlace para bajar su planilla, que anda sin JavaScript, y al final la prueba de HiGestio', () => {
    for (const ruta of rutasDelGrupo('herramientas')) {
      const html = limpio(ruta)
      const planilla = planillaDeLaPagina(ruta)
      expect(planilla, ruta).toBeDefined()
      expect(html, ruta).toContain(`href="${planilla!.archivo}" download="${nombreDelArchivo(planilla!)}"`)
      expect(html, ruta).toMatch(/href="\/registro"/)
      // La planilla dibujada es una tabla de verdad: se lee sin verla.
      expect(html, ruta).toMatch(/<caption[^>]*>La hoja [^<]+ de la planilla, con datos de ejemplo<\/caption>/)
      for (const plan of PLANES_DE_LA_VITRINA) expect(html, ruta).not.toContain(precioChileno(plan.precio))
    }
  })

  it('el pie lleva a las herramientas desde todas las páginas', () => {
    for (const ruta of ['/', '/precios', '/guias/anular-boleta-electronica']) {
      const html = limpio(ruta)
      expect(html, ruta).toContain('href="/herramientas"')
      for (const p of Object.values(PLANILLAS_GRATIS)) expect(html, ruta).toContain(`href="${p.pagina}"`)
    }
  })

  it('todo va dentro de un solo Suspense, el de PaginaPublica: es lo que React busca al hidratar', () => {
    for (const ruta of RUTAS_PRERENDERIZADAS) {
      const html = render(ruta)
      // Antes del Suspense solo pueden ir los avisos de imágenes que React sube a la cabeza.
      expect(html, ruta).toMatch(/^(?:<link\b[^>]*>)*<!--\$-->[\s\S]*<!--\/\$-->$/)
    }
  })

  it('no dibuja nada que no sea de la vitrina, ni pide la sesión', () => {
    expect(() => render('/login')).toThrow()
    expect(() => render('/boleta')).toThrow()
    expect(render('/')).not.toContain('Cargando')
  })

  it('entrega los datos de los datos estructurados desde las mismas constantes de la vitrina', () => {
    expect(PLANES_DE_LA_VITRINA).toBe(PLANES_DE_LA_LIB)
    expect(CORREO_DE_SOPORTE).toBe('contacto@higestio.com')
    expect(PROVEEDOR.domicilio).toBe('Tomé, Región del Biobío')
  })
})
