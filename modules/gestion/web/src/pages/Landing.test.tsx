import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { MemoryRouter } from 'react-router-dom'
import { describe, expect, it } from 'vitest'
import {
  ADICIONALES_DEL_PLAN,
  bloquesDeLaTabla,
  DIAS_DE_PRUEBA,
  EL_PLAN,
  LA_TABLA_DEL_PLAN,
  ORGANIZACIONES_DE_LA_VITRINA,
  enlaceAlRegistro,
  precioChileno,
  RUBROS_DE_LA_VITRINA,
  LO_QUE_NO_TE_COBRAMOS,
  LO_NUEVO,
  LO_QUE_TRAE_HIGESTIO,
} from '../lib/landing'
import { NombreConMarcas, Nuevo } from '../components/BarraDeLaVitrina'
import { Landing } from './Landing'

/**
 * LA SECCIÓN DE PRECIOS DE LA VITRINA, DIBUJADA DE VERDAD.
 *
 * Con `renderToStaticMarkup`, como `Login.test.tsx`: sin navegador y sin
 * efectos, así que se ve lo que la página trae al abrirse.
 */

/** La sección de precios, sin los comentarios vacíos con que React separa los textos. */
function laSeccionDePrecios(): string {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Landing))).replace(
    /<!-- -->/g,
    '',
  )
  const precios = /<section id="precios"[^>]*>(.*?)<\/section>/s.exec(html)?.[1]
  expect(precios, 'la sección de precios').toBeDefined()
  return precios!
}

const escapar = (texto: string) => texto.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Un renglón con puntos guía: lo de la izquierda va en el `<dt>`, con los puntos adentro. */
const termino = (texto: string) => `<dt class="flex flex-1 items-baseline gap-2.5">${texto}<span aria-hidden="true"`

/**
 * UN SOLO PLAN, CON TODO (el diseño elegido el 09-11-2026).
 */
describe('la sección de precios', () => {
  it('va en el orden del diseño', () => {
    const precios = laSeccionDePrecios()
    const orden = [
      'Un solo plan, con todo.',
      `IVA incluido y sin instalación. ${DIAS_DE_PRUEBA} días gratis, sin tarjeta.`,
      'Por mes',
      precioChileno(EL_PLAN.precio),
      'Sin permanencia',
      'Por año',
      precioChileno(EL_PLAN.precioAnual),
      'Dos meses gratis',
      `Empezar ${DIAS_DE_PRUEBA} días gratis`,
      'Todo esto, por el mismo precio',
      '<table',
      'Trae 1 local y 2 personas. Si creces, sumas:',
      'Sucursal con 2 personas',
      'Al mes, también con plan anual.',
      'Lo que no te cobramos',
      'Si se te atrasa el pago',
    ].map((texto) => [texto, precios.indexOf(texto)] as const)
    for (const [texto, lugar] of orden) expect(lugar, texto).toBeGreaterThan(-1)
    const lugares = orden.map(([, lugar]) => lugar)
    expect([...lugares].sort((a, b) => a - b)).toEqual(lugares)
  })

  it('el botón lleva al registro sin plan, y es uno solo', () => {
    const precios = laSeccionDePrecios()
    expect(precios).toMatch(/<a[^>]*href="\/registro"[^>]*>Empezar 30 días gratis<\/a>/)
    expect(precios.split('Empezar ').length - 1).toBe(1)
  })

  it('"Dos meses gratis" va en azul y "Sin permanencia" en gris, como el diseño', () => {
    const precios = laSeccionDePrecios()
    expect(precios).toMatch(/<span class="[^"]*text-acento[^"]*">Dos meses gratis<\/span>/)
    expect(precios).toMatch(/<span class="[^"]*text-tintasuave[^"]*">Sin permanencia<\/span>/)
  })

  it('el IVA incluido se dice una vez, arriba, para todos los precios', () => {
    expect(laSeccionDePrecios().split('IVA incluido').length - 1).toBe(1)
  })

  it('la tabla es una tabla de verdad: 3 columnas en el computador y 2 en el celular', () => {
    const tablas = [...laSeccionDePrecios().matchAll(/<table class="([^"]*)">(.*?)<\/table>/gs)]
    expect(tablas).toHaveLength(2)
    const [celular, computador] = tablas
    expect(celular[1]).toContain('sm:hidden')
    expect(computador[1]).toContain('hidden')
    expect(computador[1]).toContain('sm:table')
    expect([...celular[2].matchAll(/<th /g)]).toHaveLength(6)
    expect([...computador[2].matchAll(/<th /g)]).toHaveLength(6)
    for (const fila of bloquesDeLaTabla(2).flatMap((b) => b.filas)) expect(fila).toHaveLength(2)
    for (const [, , html] of tablas) {
      for (const grupo of LA_TABLA_DEL_PLAN) {
        expect(html, grupo.titulo).toMatch(new RegExp(`<th scope="col"[^>]*>${escapar(grupo.titulo)}</th>`))
        for (const cosa of grupo.cosas) expect(html, cosa).toContain(`>${cosa}</td>`)
      }
    }
  })

  it('los adicionales llevan su precio, y lo que no se cobra sus siete líneas', () => {
    const precios = laSeccionDePrecios()
    for (const { que, precio } of ADICIONALES_DEL_PLAN) {
      expect(precios, que).toContain(termino(que))
      expect(precios, que).toContain(precioChileno(precio))
    }
    expect(LO_QUE_NO_TE_COBRAMOS).toHaveLength(7)
    for (const { que, cuanto } of LO_QUE_NO_TE_COBRAMOS) {
      expect(precios, que).toContain(termino(que))
      expect(precios, que).toContain(cuanto)
    }
  })

  it('los puntos guía son adorno: el lector de pantalla no los lee', () => {
    const puntos = [...laSeccionDePrecios().matchAll(/<span[^>]*border-dotted[^>]*>/g)].map((m) => m[0])
    expect(puntos).toHaveLength(ADICIONALES_DEL_PLAN.length + LO_QUE_NO_TE_COBRAMOS.length)
    for (const punto of puntos) expect(punto).toContain('aria-hidden="true"')
  })

  it('no conserva lo que el diseño ya no tiene', () => {
    const precios = laSeccionDePrecios()
    expect(precios).not.toMatch(/soporte por correo|Mándanos tu Excel|El precio, a la vista|Descuento, dos meses|<article/)
    expect(precios).not.toMatch(/pyme/i)
  })

  it('ya no abre pantallas encima desde el precio: esas quedaron en los módulos', () => {
    const precios = laSeccionDePrecios()

    expect(precios).not.toContain('Ver la pantalla')
    expect(precios).not.toContain('<dialog')
    expect(precios).not.toContain('aria-haspopup="dialog"')
  })
})

/** La página entera, sin los comentarios vacíos con que React separa los textos. */
function laPagina(): string {
  return renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Landing))).replace(/<!-- -->/g, '')
}

function laSeccion(id: string): string {
  const seccion = new RegExp(`<section[^>]*id="${id}"[^>]*>(.*?)</section>`, 's').exec(laPagina())?.[1]
  expect(seccion, `la sección ${id}`).toBeDefined()
  return seccion!
}

/**
 * QUIÉNES NOS ACOMPAÑAN, bajo la portada y quietos (la "M5", 03-11-2026).
 */
describe('las instituciones bajo la portada', () => {
  function laFranja(): string {
    const franja = /<section[^>]*>((?:(?!<\/section>).)*Nos acompañan(?:(?!<\/section>).)*)<\/section>/s.exec(laPagina())?.[1]
    expect(franja, 'la sección de instituciones').toBeDefined()
    return franja!
  }

  it('cada institución sale una vez, con su nombre para el lector de pantalla', () => {
    const franja = laFranja()
    for (const org of ORGANIZACIONES_DE_LA_VITRINA) {
      expect(franja.split(`alt="${org.nombre}"`).length - 1, org.nombre).toBe(1)
    }
  })

  it('sin cifras: Danilo las sacó el 03-11-2026', () => {
    expect(laFranja()).not.toMatch(/cifra|Por completar/i)
  })

  it('va justo después de la portada, antes de lo nuevo', () => {
    const pagina = laPagina()
    expect(pagina.indexOf('Nos acompañan')).toBeGreaterThan(pagina.indexOf('</h1>'))
    expect(pagina.indexOf('Nos acompañan')).toBeLessThan(pagina.indexOf('id="nuevo"'))
  })

  it('cada logo de la lista existe en public/organizaciones', () => {
    // Vite lista los archivos sin cargarlos; la clave es la ruta relativa.
    const archivos = Object.keys(import.meta.glob('../../public/organizaciones/*', { query: '?url' })).map((ruta) =>
      ruta.replace('../../public', ''),
    )
    for (const org of ORGANIZACIONES_DE_LA_VITRINA) expect(archivos, org.logo).toContain(org.logo)
  })

  it('el logo que solo existe en blanco va sobre su color, y la imagen no se tiñe', () => {
    const conFondo = ORGANIZACIONES_DE_LA_VITRINA.filter((o) => o.fondo !== undefined)
    expect(conFondo.length).toBeGreaterThan(0)
    const franja = laFranja()
    for (const org of conFondo) {
      const placa = new RegExp(
        `<span[^>]*background-color:\\s*${org.fondo!.replace('#', '#?')}[^>]*>\\s*<img[^>]*src="${org.logo}"[^>]*>`,
        'i',
      ).exec(franja)
      expect(placa, org.nombre).not.toBeNull()
      const imagen = /<img[^>]*class="([^"]*)"/.exec(placa![0])![1]
      expect(imagen, org.nombre).not.toMatch(/grayscale/)
    }
  })
})

/**
 * EL ORDEN DE LA PÁGINA Y LA BARRA (la "M5", 03-11-2026): "le faltaba orden" y
 * "tiene que estar todo lo nuevo a la vista".
 */
describe('el orden de la portada', () => {
  it('las secciones van en el orden de la M5', () => {
    const pagina = laPagina()
    const orden = ['nuevo', 'producto', 'como-se-usa', 'rubros', 'equipos', 'precios', 'nosotros', 'convenios', 'preguntas'].map((id) =>
      pagina.indexOf(`<section id="${id}"`),
    )
    for (const i of orden) expect(i).toBeGreaterThan(-1)
    expect([...orden].sort((x, y) => x - y)).toEqual(orden)
  })

  it('la barra tiene sus seis entradas, en orden, y Producto y Rubros abren su menú', () => {
    // Desde el 24-11-2026 cada entrada lleva a una página (Google no indexa
    // una sección), el restaurant está dentro de Rubros y Ayuda pasó al pie.
    const barra = /<header[^>]*>(.*?)<\/header>/s.exec(laPagina())![1]
    const nav = /<nav aria-label="Principal"[^>]*>(.*?)<\/nav>/s.exec(barra)![1]
    const entradas = [...nav.matchAll(/<(?:a|button)[^>]*>([^<]+)/g)].map((m) => m[1].trim())
    expect(entradas).toEqual(['Producto', 'Rubros', 'Precios', 'Guías', 'Convenios', 'Quiénes somos'])
    expect(nav).toContain('aria-controls="menu-producto"')
    expect(nav).toContain('aria-controls="menu-rubros"')
    for (const a of ['/precios', '/guias', '/convenios', '/quienes-somos']) expect(nav).toContain(`href="${a}"`)
  })

  it('el logo de la barra y el del pie llevan al inicio de la portada', () => {
    const pagina = laPagina()
    const barra = /<header[^>]*>(.*?)<\/header>/s.exec(pagina)![1]
    const pie = /<footer[^>]*>(.*?)<\/footer>/s.exec(pagina)![1]
    for (const [donde, html] of [['barra', barra], ['pie', pie]]) {
      expect(html, donde).toMatch(/<a href="\/"[^>]*>\s*<img src="\/marca\/logo-barra.webp"/)
    }
  })

  it('arriba de todo va la franja de lo nuevo, que lleva a bajar la caja', () => {
    const pagina = laPagina()
    const franja = pagina.indexOf('Nuevo:</strong>')
    expect(franja).toBeGreaterThan(-1)
    expect(franja).toBeLessThan(pagina.indexOf('<header'))
    expect(pagina.slice(franja, franja + 400)).toContain('href="/descargar"')
  })

  it('el restaurant no tiene sección acá: va en su propia página', () => {
    const pagina = laPagina()
    expect(pagina).not.toContain('id="restaurantes"')
    expect(pagina.toLowerCase()).not.toMatch(/comanda|propina|salón/)
  })

  it('no publica ningún teléfono ni testimonios inventados', () => {
    const pagina = laPagina()
    expect(pagina).not.toContain('tel:')
    expect(pagina).not.toMatch(/Por completar/i)
  })
})

describe('lo nuevo y todo lo que trae', () => {
  it('lo nuevo lista cada novedad y ofrece bajar la caja', () => {
    const nuevo = laSeccion('nuevo')
    for (const n of LO_NUEVO) expect(nuevo, n.titulo).toContain(n.titulo)
    expect(nuevo).toContain('href="/descargar"')
    expect(nuevo).toContain('/vitrina/caja-instalada.webp')
  })

  it('todo lo que trae muestra cada cosa en su grupo, con la marca de lo nuevo', () => {
    const producto = laSeccion('producto')
    // Sin etiquetas: la última palabra del nombre va en su propio <span> (ver abajo).
    const texto = producto.replace(/<[^>]+>/g, '')
    for (const g of LO_QUE_TRAE_HIGESTIO) {
      expect(producto, g.titulo).toContain(`${g.titulo}</h3>`)
      for (const c of g.cosas) expect(texto, c.nombre).toContain(c.nombre)
    }
    const marcas = producto.split('>Nuevo</span>').length - 1
    expect(marcas).toBe(LO_QUE_TRAE_HIGESTIO.flatMap((g) => g.cosas).filter((c) => c.nuevo === true).length)
  })

  it('el Nuevo va pegado a la última palabra: si no cabe, baja con ella y no queda solo debajo del nombre', () => {
    const producto = laSeccion('producto')
    for (const c of LO_QUE_TRAE_HIGESTIO.flatMap((g) => g.cosas).filter((c) => c.nuevo === true)) {
      const ultima = c.nombre.split(' ').at(-1)!
      expect(producto, c.nombre).toMatch(new RegExp(`<span class="whitespace-nowrap">${escapar(ultima)}<span[^>]*>Nuevo</span>`))
    }
  })

  it('lo mismo en el menú Producto de la barra, que usa la misma pieza', () => {
    const html = renderToStaticMarkup(createElement(NombreConMarcas, { nombre: 'Caja para el computador', children: createElement(Nuevo) }))
    expect(html).toMatch(/^Caja para el <span class="whitespace-nowrap">computador<span[^>]*>Nuevo<\/span><\/span>$/)
  })
})

/**
 * LAS PREGUNTAS Y EL CIERRE (la "F2" del lienzo, elegida el 19-09-2026).
 */
function laSeccionDePreguntas(): string {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Landing))).replace(/<!-- -->/g, '')
  const preguntas = /<section[^>]*id="preguntas"[^>]*>(.*?)<\/section>/s.exec(html)?.[1]
  expect(preguntas, 'la sección de preguntas').toBeDefined()
  return preguntas!
}

/** El cierre no lleva id: es la última sección de la página, antes del pie. */
function elCierre(): string {
  const html = renderToStaticMarkup(createElement(MemoryRouter, null, createElement(Landing))).replace(/<!-- -->/g, '')
  const secciones = [...html.matchAll(/<section[^>]*>(.*?)<\/section>/gs)]
  expect(secciones.length, 'las secciones de la vitrina').toBeGreaterThan(3)
  return secciones[secciones.length - 1][1]
}

describe('las preguntas', () => {
  it('se leen sin tocar nada: ninguna viene escondida', () => {
    const preguntas = laSeccionDePreguntas()

    expect(preguntas).not.toContain('<details')
    expect(preguntas).not.toContain('<summary')
  })

  it('cada pregunta trae su respuesta escrita, y la pregunta es un título', () => {
    const preguntas = laSeccionDePreguntas()
    const titulos = [...preguntas.matchAll(/<h3[^>]*>([^<]+)<\/h3>/g)].map((m) => m[1])

    expect(titulos.length).toBeGreaterThanOrEqual(7)
    for (const titulo of titulos) expect(titulo, titulo).toMatch(/^¿.+\?$/)
    // La respuesta va enseguida del título, en el mismo bloque.
    for (const titulo of titulos) {
      const despues = preguntas.slice(preguntas.indexOf(titulo) + titulo.length)
      expect(despues.slice(0, 400), titulo).toMatch(/<p class="mt-2[^"]*">.{40,}/)
    }
  })

  it('la última va sin raya abajo, como la tabla de precios', () => {
    const bloques = [...laSeccionDePreguntas().matchAll(/<div class="(?:py-5|border-b border-lineapapel py-5|py-5 border-b border-lineapapel)[^"]*">/g)]

    expect(bloques.length).toBeGreaterThanOrEqual(7)
    expect(bloques[bloques.length - 1][0]).not.toContain('border-b')
  })
})

describe('el cierre', () => {
  it('dice en una línea lo que antes decía la boleta', () => {
    const cierre = elCierre()

    expect(cierre).toContain(`${DIAS_DE_PRUEBA} días gratis`)
    for (const cosa of ['sin tarjeta', 'sin instalación', 'sin permanencia']) {
      expect(cierre, cosa).toContain(cosa)
    }
  })

  it('ya no imprime un papel: la boleta queda en el inicio y en el SII', () => {
    const cierre = elCierre()

    expect(cierre).not.toMatch(/class="papel/)
    expect(cierre).not.toContain('TOTAL HOY')
  })

  it('termina con el botón que crea el negocio', () => {
    expect(elCierre()).toMatch(/<a[^>]*href="\/registro"[^>]*>Crear mi negocio<\/a>/)
  })
})

/**
 * LOS RUBROS, LOS CUATRO A LA VISTA (la "M5", 03-11-2026).
 */
describe('la sección de rubros', () => {
  it('muestra los cuatro rubros a la vez, con su dolor y lo que trae', () => {
    const rubros = laSeccion('rubros')
    for (const r of RUBROS_DE_LA_VITRINA) {
      expect(rubros, r.nombre).toContain(r.nombre)
      expect(rubros, r.nombre).toContain(r.dolor)
      for (const cosa of r.trae) expect(rubros, cosa).toContain(cosa)
    }
  })

  it('ya no gira solo: no hay pestañas ni paneles escondidos', () => {
    const rubros = laSeccion('rubros')
    expect(rubros).not.toContain('role="tab"')
    expect(rubros).not.toContain('inert')
  })

  it('cada rubro ofrece probar SU rubro, sin nombrar un plan', () => {
    const rubros = laSeccion('rubros')
    for (const r of RUBROS_DE_LA_VITRINA) {
      expect(rubros, r.nombre).toContain(`href="${enlaceAlRegistro({ rubro: r.codigo })}"`)
    }
    expect(rubros).not.toMatch(/pyme/i)
  })
})
