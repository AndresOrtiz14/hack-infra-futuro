import { existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { PAGINAS, rutasDelGrupo } from '../../../servidor/metadatos.js'
import { DIAS_DE_PRUEBA, PLANES_DE_LA_VITRINA, precioChileno } from '../landing'
import { ENLACE_DEL_RESTAURANT, PRECIO_DEL_RESTAURANT } from '../restaurantes'
import { PAGINAS_DE_FUNCION } from './funciones'
import { GUIAS } from './guias'
import { HERRAMIENTAS } from './herramientas'
import { PANTALLAS } from './pantallas'
import { PLANILLAS_GRATIS } from './planillas'
import { hojasDeLaPlanilla, textosDeLaPlanilla } from './planillas-en-excel'
import { PAGINAS_DE_RUBRO } from './rubros'
import type { PaginaDeContenido } from './tipos'
import { VIDEOS } from './videos'

/**
 * LO QUE DICEN LAS PÁGINAS DE CONTENIDO (rubros, funciones, guías y
 * herramientas), contra las mismas reglas del resto de la vitrina: se lee
 * como en Chile y no promete nada que el sistema no haga hoy.
 */

const GRUPOS = [
  ['rubros', PAGINAS_DE_RUBRO],
  ['funciones', PAGINAS_DE_FUNCION],
  ['guias', GUIAS],
  ['herramientas', HERRAMIENTAS],
] as const

const TODAS: PaginaDeContenido[] = GRUPOS.flatMap(([, paginas]) => paginas)

/** Todo lo que una página dice, en una lista. */
function textosDe(p: PaginaDeContenido): string[] {
  return [
    p.h1,
    p.bajada,
    p.accion.texto,
    ...p.secciones.flatMap((s) => [s.titulo, ...s.parrafos, ...(s.lista ?? []), ...(s.pasos ?? []), ...(s.tabla ? [...s.tabla.encabezados, ...s.tabla.filas.flat()] : [])]),
    ...p.preguntas.flatMap((q) => [q.pregunta, q.respuesta]),
    ...(p.fuentes ?? []).map((f) => f.texto),
    ...(p.conHigestio ? [p.conHigestio.titulo, p.conHigestio.texto, ...(p.conHigestio.lista ?? [])] : []),
    ...(p.planilla ? [...p.planilla.vista.encabezados, ...p.planilla.vista.filas.flat()] : []),
  ]
}

/** Lo que dice por dentro cada planilla gratis: también lo lee el comerciante. */
const PLANILLAS = Object.keys(PLANILLAS_GRATIS).map((codigo) => ({
  codigo,
  textos: textosDeLaPlanilla(hojasDeLaPlanilla(codigo as keyof typeof PLANILLAS_GRATIS)),
}))

/** Los precios de los planes, como se escriben en la vitrina. Ninguna página fuera de los precios los escribe a mano. */
const PRECIOS_DE_LOS_PLANES = [
  ...PLANES_DE_LA_VITRINA.flatMap((p) => [p.precio, ...(typeof p.precioAnual === 'number' ? [p.precioAnual] : [])]),
  ...(PRECIO_DEL_RESTAURANT !== null ? [PRECIO_DEL_RESTAURANT] : []),
].map(precioChileno)

const esDelRestaurant = (p: PaginaDeContenido) => p.plan === 'restaurant'
const VOSEO =
  /(?<!\p{L})(tenés|podés|querés|sabés|hacés|cobrás|vendés|pagás|buscá|escaneá|pegá|consultá|mirá|entrá|probá|cargá|usá|elegí|sos|vos|tené|poné|decí|andá|vení)(?!\p{L})/iu

describe('cada grupo de páginas de contenido', () => {
  for (const [grupo, paginas] of GRUPOS) {
    it(`${grupo}: son las mismas rutas, en el mismo orden, que la tabla de metadatos.js`, () => {
      expect(paginas.map((p) => p.ruta)).toEqual(rutasDelGrupo(grupo))
    })
  }
})

describe('cómo se lee', () => {
  it('sin guiones largos ni rayas', () => {
    for (const p of TODAS) expect(textosDe(p).filter((t) => /[—–]|\s-\s/.test(t)), p.ruta).toEqual([])
    for (const p of PLANILLAS) expect(p.textos.filter((t) => /[—–]|\s-\s/.test(t)), p.codigo).toEqual([])
  })

  it('en tuteo chileno, sin voseo', () => {
    for (const p of TODAS) expect(textosDe(p).filter((t) => VOSEO.test(t)), p.ruta).toEqual([])
    for (const p of PLANILLAS) expect(p.textos.filter((t) => VOSEO.test(t)), p.codigo).toEqual([])
  })

  it('las planillas tampoco llevan emojis ni teléfonos', () => {
    for (const p of PLANILLAS) {
      const texto = p.textos.join(' ')
      expect(texto, p.codigo).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(texto, p.codigo).not.toMatch(/\+56|whatsapp/i)
    }
  })

  it('sin emojis, sin teléfonos y sin nada por completar', () => {
    for (const p of TODAS) {
      const texto = textosDe(p).join(' ')
      expect(texto, p.ruta).not.toMatch(/\p{Extended_Pictographic}/u)
      expect(texto, p.ruta).not.toMatch(/\+56|tel:|whatsapp/i)
      expect(texto, p.ruta).not.toMatch(/por completar|lorem|xxx|todo:/i)
    }
  })

  it('en Chile es garzón, no mozo', () => {
    for (const p of TODAS) expect(textosDe(p).join(' ').toLowerCase(), p.ruta).not.toMatch(/(?<!\p{L})mozos?(?!\p{L})/u)
  })

  it('el titular es corto y la bajada también', () => {
    for (const p of TODAS) {
      expect(p.h1.length, p.ruta).toBeLessThanOrEqual(80)
      expect(p.bajada.length, p.ruta).toBeLessThanOrEqual(240)
    }
  })

  it('cada sección dice algo y su título cierra como en la portada', () => {
    for (const p of TODAS) {
      for (const s of p.secciones) {
        expect(s.parrafos.length, `${p.ruta}: ${s.titulo}`).toBeGreaterThan(0)
        expect(s.titulo, p.ruta).toMatch(/[.?]$/)
      }
    }
  })

  it('las tablas tienen tantas celdas por fila como encabezados', () => {
    for (const p of TODAS) {
      for (const s of p.secciones) {
        for (const fila of s.tabla?.filas ?? []) expect(fila.length, `${p.ruta}: ${s.titulo}`).toBe(s.tabla!.encabezados.length)
      }
    }
  })
})

describe('lo que promete es cierto', () => {
  it('no dice que el SII lo autorizó ni lo certificó', () => {
    for (const p of TODAS) expect(textosDe(p).join(' '), p.ruta).not.toMatch(/autorizad[oa] por el sii|certificad[oa] por el sii|homologad/i)
  })

  it('los días de prueba son los de la vitrina', () => {
    for (const p of TODAS) {
      for (const [, dias] of textosDe(p).join(' ').matchAll(/(\d+) días (?:gratis|de prueba)/g)) expect(Number(dias), p.ruta).toBe(DIAS_DE_PRUEBA)
    }
  })

  it('no escribe precios de planes a mano: el precio sale de la lista de la vitrina', () => {
    for (const p of [...PAGINAS_DE_RUBRO, ...PAGINAS_DE_FUNCION]) {
      expect(textosDe(p).join(' '), p.ruta).not.toMatch(/\$\s?\d{2}\.\d{3}(?!\.)/)
    }
  })

  it('las herramientas y sus planillas no nombran ningún precio de HiGestio: hablan de plata del negocio, no de la nuestra', () => {
    // El que llega por una planilla gratis todavía no compra, y Danilo no
    // factura nada antes de Corfo. Los montos de los ejemplos ($20.000 de
    // fondo) sí van: son del cuadre, no un precio.
    expect(PRECIOS_DE_LOS_PLANES.length).toBeGreaterThan(0)
    const textos = [...HERRAMIENTAS.map((p) => ({ que: p.ruta, texto: textosDe(p).join(' ') })), ...PLANILLAS.map((p) => ({ que: p.codigo, texto: p.textos.join(' ') }))]
    for (const { que, texto } of textos) {
      for (const precio of PRECIOS_DE_LOS_PLANES) expect(texto, que).not.toContain(precio)
      expect(texto, que).not.toMatch(/\$\s?[\d.]+\s*(al mes|mensual)|plan (inicio|pyme)/i)
    }
    for (const p of HERRAMIENTAS) expect(p.plan, p.ruta).toBeUndefined()
  })

  it('no nombra el plan Pro, que se eliminó el 16-09-2026', () => {
    for (const p of TODAS) expect(textosDe(p).join(' '), p.ruta).not.toMatch(/plan Pro\b/i)
  })

  // UN SOLO PLAN (decisión de Danilo, 08-11-2026). Estas páginas nacieron el
  // 24-11-2026 eligiendo entre Inicio y Pyme ("hasta 4 locales con el plan
  // Pyme", "la producción es del plan Pyme"), y se pusieron al día el
  // 25-11-2026: lo que era de Pyme viene incluido, y lo que suma locales o
  // personas es un adicional, con su precio en la caja del precio.
  it('no nombra el plan Pyme ni el plan Inicio: hay uno solo', () => {
    for (const p of TODAS) {
      const texto = textosDe(p).join(' ')
      expect(texto, p.ruta).not.toMatch(/plan (pyme|inicio)\b|inicio a pyme|(dos|los dos|ambos) planes|qué plan/i)
      expect(texto, p.ruta).not.toMatch(/\bPyme\b|\b(el|del) Inicio\b/)
      // Los topes del plan Pyme: con el plan único no hay tope por local.
      expect(texto, p.ruta).not.toMatch(/hasta 4 locales|7 personas|siete por cada local/i)
    }
  })

  it('las páginas de HiGestio con precio muestran el plan único; las del restaurant, el suyo', () => {
    for (const p of TODAS) if (p.plan !== undefined) expect(['higestio', 'restaurant'], p.ruta).toContain(p.plan)
    for (const p of [...PAGINAS_DE_RUBRO, ...PAGINAS_DE_FUNCION].filter((x) => !esDelRestaurant(x))) expect(p.plan, p.ruta).toBe('higestio')
  })

  it('la prueba lleva al registro sin elegir plan: el registro ya no pregunta cuál', () => {
    for (const p of TODAS) expect(p.accion.a, p.ruta).not.toMatch(/[?&]plan=/)
  })

  it('la botillería no promete el horario del alcohol ni el carnet: no están en el sistema', () => {
    for (const p of TODAS) {
      const texto = textosDe(p).join(' ').toLowerCase()
      expect(texto, p.ruta).not.toMatch(/carnet/)
      expect(texto, p.ruta).not.toMatch(/horario[^.]{0,60}alcohol|alcohol[^.]{0,60}horario/)
    }
  })

  it('en HiGestio, las máquinas que se conectan son Mercado Pago Point y TUU: las demás solo se nombran en las guías', () => {
    for (const p of [...PAGINAS_DE_RUBRO, ...PAGINAS_DE_FUNCION, ...HERRAMIENTAS].filter((x) => !esDelRestaurant(x))) {
      expect(textosDe(p).join(' '), p.ruta).not.toMatch(/transbank|getnet|klap|sumup|compraqui/i)
    }
  })

  it('las páginas de HiGestio no hablan del restaurant: tiene su propia página', () => {
    for (const p of TODAS.filter((x) => !esDelRestaurant(x))) {
      expect(textosDe(p).join(' ').toLowerCase(), p.ruta).not.toMatch(/comanda|propina|salón|garzón/)
    }
  })

  it('las del restaurant no prometen la boleta ni el SII, ni nombran las máquinas de tarjetas, y de delivery solo Uber Eats', () => {
    // Las mismas reglas de la página para restaurantes (Restaurantes.test.tsx):
    // en el restaurant la boleta sigue simulada hasta certificarla.
    for (const p of TODAS.filter(esDelRestaurant)) {
      const texto = textosDe(p).join(' ')
      expect(texto, p.ruta).not.toMatch(/boleta|factura|\bSII\b/i)
      expect(texto, p.ruta).not.toMatch(/mercado pago|\btuu\b|point/i)
      expect(texto, p.ruta).not.toMatch(/pedidosya|rappi|didi/i)
      expect(p.accion.a, p.ruta).toBe(ENLACE_DEL_RESTAURANT)
    }
  })
})

describe('los enlaces y lo que se muestra', () => {
  it('cada relacionada es otra página de la tabla', () => {
    for (const p of TODAS) {
      expect(p.relacionadas.length, p.ruta).toBeGreaterThan(0)
      for (const r of p.relacionadas) {
        expect(Object.keys(PAGINAS), `${p.ruta} -> ${r}`).toContain(r)
        expect(r, p.ruta).not.toBe(p.ruta)
      }
    }
  })

  it('la acción lleva a la prueba de HiGestio o, en el restaurant, a crear el restaurant', () => {
    for (const p of TODAS.filter((x) => !esDelRestaurant(x))) expect(p.accion.a, p.ruta).toMatch(/^\/registro(\?|$)/)
  })

  it('cada pantalla y cada video que se usa existe en public', () => {
    const publico = (ruta: string) => fileURLToPath(new URL(`../../../public${ruta}`, import.meta.url))
    for (const p of TODAS) {
      for (const v of [p.visual, ...p.secciones.map((s) => s.visual)]) {
        if (v?.tipo === 'pantalla') expect(existsSync(publico(PANTALLAS[v.codigo].src)), `${p.ruta}: ${v.codigo}`).toBe(true)
        if (v?.tipo === 'video') {
          for (const archivo of [VIDEOS[v.codigo].webm, VIDEOS[v.codigo].mp4, VIDEOS[v.codigo].poster]) {
            expect(existsSync(publico(archivo)), `${p.ruta}: ${archivo}`).toBe(true)
          }
        }
      }
    }
  })

  it('rubros y funciones traen al menos tres secciones y tres preguntas', () => {
    for (const p of [...PAGINAS_DE_RUBRO, ...PAGINAS_DE_FUNCION]) {
      expect(p.secciones.length, p.ruta).toBeGreaterThanOrEqual(3)
      expect(p.preguntas.length, p.ruta).toBeGreaterThanOrEqual(3)
    }
  })
})

describe('las guías', () => {
  it('cada una dice cuándo se revisó, de dónde sale y cómo lo resuelve HiGestio', () => {
    for (const g of GUIAS) {
      expect(g.revisada, g.ruta).toMatch(/^\d{2}-\d{2}-\d{4}$/)
      expect(g.fuentes?.length ?? 0, g.ruta).toBeGreaterThan(0)
      for (const f of g.fuentes ?? []) expect(f.url, g.ruta).toMatch(/^https:\/\//)
      expect(g.conHigestio, g.ruta).toBeDefined()
    }
  })

  it('las guías no llevan pantalla al lado del titular: se leen como un artículo', () => {
    for (const g of GUIAS) expect(g.visual, g.ruta).toBeUndefined()
  })
})

describe('las herramientas', () => {
  it('cada una baja su planilla, y la planilla dice que esa es su página', () => {
    for (const p of HERRAMIENTAS) {
      expect(p.planilla, p.ruta).toBeDefined()
      expect(PLANILLAS_GRATIS[p.planilla!.codigo].pagina, p.ruta).toBe(p.ruta)
    }
    expect(HERRAMIENTAS.map((p) => p.planilla?.codigo).sort()).toEqual(Object.keys(PLANILLAS_GRATIS).sort())
  })

  it('cada planilla se baja desde /herramientas, como .xlsx, con un nombre distinto', () => {
    const archivos = Object.values(PLANILLAS_GRATIS).map((p) => p.archivo)
    for (const a of archivos) expect(a).toMatch(/^\/herramientas\/[a-z0-9-]+\.xlsx$/)
    expect(new Set(archivos).size).toBe(archivos.length)
  })

  it('termina con cómo se hace en HiGestio: la prueba y la página de la función que hace lo mismo', () => {
    for (const p of HERRAMIENTAS) {
      expect(p.accion.a, p.ruta).toMatch(/^\/registro(\?|$)/)
      expect(p.accion.texto, p.ruta).toContain(`${DIAS_DE_PRUEBA} días gratis`)
      expect(p.conHigestio?.lista?.length ?? 0, p.ruta).toBeGreaterThan(0)
      const funcion = p.conHigestio?.pagina
      expect(funcion, p.ruta).toBeDefined()
      expect(PAGINAS[funcion!]?.grupo, p.ruta).toBe('funciones')
      expect(p.relacionadas, p.ruta).toContain(funcion)
    }
  })

  it('lo que muestra la vista está en la planilla: la hoja, sus títulos y sus renglones', () => {
    for (const p of HERRAMIENTAS) {
      const { codigo, vista } = p.planilla!
      const hoja = hojasDeLaPlanilla(codigo).find((h) => h.sheet === vista.hoja)
      expect(hoja, `${p.ruta}: ${vista.hoja}`).toBeDefined()
      const textos = textosDeLaPlanilla([hoja!])
      for (const titulo of vista.encabezados) expect(textos, p.ruta).toContain(titulo)
      // Sin encabezados, la primera columna dice qué es cada renglón: tiene que estar igual.
      if (vista.encabezados.length === 0) for (const fila of vista.filas) expect(textos, p.ruta).toContain(fila[0])
      for (const fila of vista.filas) expect(fila.length, p.ruta).toBe(vista.encabezados.length || vista.filas[0].length)
    }
  })

  it('las herramientas no llevan pantalla del sistema al lado del titular: llevan su planilla', () => {
    for (const p of HERRAMIENTAS) expect(p.visual, p.ruta).toBeUndefined()
  })
})
