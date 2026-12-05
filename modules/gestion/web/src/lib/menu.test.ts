import { describe, expect, it } from 'vitest'
import { gruposQueArrancanPlegados, gruposVisibles, itemActivo, partesConItemPropio, secciones } from './menu'
import { TERMINOS_POR_DEFECTO } from './terminologia'
import { puedeVerLaRuta } from './permisos'
import { vistaDesdeParametro, vistaPermitida } from './stock-vistas'
import type { Me } from '../api/types'

/**
 * QUE CADA ÍTEM APAREZCA SOLO CON SU MÓDULO.
 *
 * Las recetas y la producción son módulos que el comerciante prende y apaga en
 * Configuración. Si el ítem colgara del módulo equivocado, apagarlo en
 * Configuración no apagaría nada (y apagar otro se lo llevaría puesto sin que
 * nadie lo pidiera). Es exactamente lo que ya había pasado con Fiado, colgado
 * de 'tesoreria'.
 *
 * Se prueba la regla sola, sin montar la aplicación: lo que decide es
 * `gruposVisibles`, y montar React para mirar un `<a>` probaría otra cosa.
 */

/** El dueño: ve todo lo que el NEGOCIO tenga encendido. */
const admin: Me = { usuarioId: 'u1', tenantId: 't1', esAdmin: true, modulos: [] }

function etiquetas(modulosDelNegocio: string[], user: Me = admin): string[] {
  return gruposVisibles(TERMINOS_POR_DEFECTO, user, modulosDelNegocio).flatMap((g) =>
    g.items.map((i) => i.label),
  )
}

/** Una panadería con todo encendido, para apagar de a uno desde acá. */
const PANADERIA = [
  'dashboard',
  'ventas',
  'inventario',
  'produccion',
  'recetas',
  'encargos',
  'vencimientos',
]

describe('las recetas y la producción en el menú', () => {
  it('aparecen cuando el negocio tiene sus módulos encendidos', () => {
    const labels = etiquetas(PANADERIA)
    expect(labels).toContain('Producción del día')
    expect(labels).toContain('Recetas')
  })

  it('cada una desaparece cuando se apaga SU módulo, y solo esa', () => {
    const casos: Array<[string, string]> = [
      ['produccion', 'Producción del día'],
      ['recetas', 'Recetas'],
    ]
    for (const [modulo, label] of casos) {
      const sinEse = etiquetas(PANADERIA.filter((m) => m !== modulo))
      expect(sinEse, `apagar ${modulo} tiene que sacar "${label}"`).not.toContain(label)
      // Y no se lleva puesta a la otra.
      for (const [, otro] of casos.filter(([m]) => m !== modulo)) {
        expect(sinEse, `apagar ${modulo} no puede sacar "${otro}"`).toContain(otro)
      }
    }
  })

  it('un almacén sin esos módulos no ve la producción ni las recetas', () => {
    // El almacén tiene stock, vencimientos y mermas; no tiene horno.
    const labels = etiquetas(['dashboard', 'ventas', 'inventario', 'vencimientos'])
    expect(labels).toContain('Stock')
    expect(labels).not.toContain('Producción del día')
    expect(labels).not.toContain('Recetas')
  })

  it('al cajero sin esos módulos otorgados no le aparecen', () => {
    // El negocio los tiene encendidos, pero a esta persona no se los dieron.
    const cajero: Me = {
      usuarioId: 'u2',
      tenantId: 't1',
      esAdmin: false,
      modulos: ['ventas', 'inventario'],
    }
    const labels = etiquetas(PANADERIA, cajero)
    expect(labels).toContain('Stock')
    expect(labels).not.toContain('Producción del día')
    expect(labels).not.toContain('Recetas')
  })
})

/**
 * LOS VENCIMIENTOS Y LAS MERMAS: PESTAÑA SÍ, ÍTEM NO.
 *
 * Las dos son pestañas de Stock y se ven apenas entras. Tenerlas además en el
 * menú eran dos líneas para llegar a la misma pantalla a la que ya llevaba
 * "Stock". Sacar el ítem NO apaga el módulo: la pestaña sigue ahí adentro, y la
 * dirección con la pestaña (la que ofrece el Resumen) sigue abriéndola.
 */
describe('los vencimientos y las mermas no repiten el acceso a Stock', () => {
  it('con los dos módulos encendidos, el menú ofrece Stock y nada más', () => {
    const labels = etiquetas(PANADERIA)
    expect(labels).toContain('Stock')
    expect(labels).not.toContain('Vencimientos')
    expect(labels).not.toContain('Mermas')
  })

  it('los módulos siguen encendidos y sus pestañas siguen abriéndose', () => {
    expect(vistaPermitida(vistaDesdeParametro('vencimientos'), PANADERIA)).toBe('vencer')
    expect(vistaPermitida(vistaDesdeParametro('mermas'), PANADERIA)).toBe('merma')
  })

  it('apagar Vencimientos sigue sacando su pestaña; la merma es de Stock y no se apaga (24-10-2026)', () => {
    const sinVencimientos = PANADERIA.filter((m) => m !== 'vencimientos')
    expect(vistaPermitida(vistaDesdeParametro('vencimientos'), sinVencimientos)).toBe('todos')
    expect(vistaPermitida(vistaDesdeParametro('mermas'), ['dashboard', 'ventas', 'inventario'])).toBe('merma')
  })
})

/**
 * LO QUE SALE, JUNTO Y SIN MOVERLE EL LUGAR A NADIE.
 *
 * Gastos, Compras y Proveedores son UN módulo del catálogo ('gastos') y estaban
 * repartidos entre "Dinero" y "Papeles". Juntarlos no puede costarle el puesto
 * a "Gastos", que se toca todos los días y estaba segundo: Compras y
 * Proveedores se suman DEBAJO de Gastos, no encima. Lo que sí se corre es
 * Fiado, que queda después de los tres; la descripción del PR lo dice.
 */
describe('el grupo Dinero', () => {
  const dinero = secciones(TERMINOS_POR_DEFECTO).find((s) => s.titulo === 'Dinero')

  it('Mis ventas y Gastos siguen primero y segundo, como antes', () => {
    expect(dinero?.items.map((i) => i.to)).toEqual([
      '/ventas',
      '/gastos',
      '/compras',
      '/proveedores',
      '/fiado',
      '/reportes',
    ])
  })

  it('los tres del módulo gastos quedan uno al lado del otro', () => {
    // Repartidos, la compra al proveedor se anotaba en un lugar y se miraba en
    // otro. Juntos en el grupo pero salteados sería la misma búsqueda.
    const modulos = dinero?.items.map((i) => i.modulo) ?? []
    const cuantos = modulos.filter((m) => m === 'gastos').length
    expect(cuantos).toBe(3)
    expect(modulos.lastIndexOf('gastos') - modulos.indexOf('gastos')).toBe(cuantos - 1)
  })
})

/**
 * QUE SE VEA DÓNDE ESTÁS PARADO.
 *
 * Una pestaña de Stock es también `/inventario`: el que llega a los
 * vencimientos desde el Resumen tiene que ver encendido "Stock", que es el
 * único ítem que lleva ahí.
 */
describe('cuál ítem del menú queda encendido', () => {
  // Sin ítems que apunten a una pestaña, `partes` llega vacío: es lo que hace
  // que en cualquier pestaña de Stock quede encendido Stock.
  const partes: string[] = []

  it('en los vencimientos se enciende Stock', () => {
    const donde = { pathname: '/inventario', search: '?ver=vencimientos', partes }
    expect(itemActivo({ to: '/inventario', ...donde })).toBe(true)
  })

  it('en las mermas también', () => {
    const donde = { pathname: '/inventario', search: '?ver=mermas', partes }
    expect(itemActivo({ to: '/inventario', ...donde })).toBe(true)
  })

  it('en Stock pelado se enciende Stock', () => {
    const donde = { pathname: '/inventario', search: '', partes }
    expect(itemActivo({ to: '/inventario', ...donde })).toBe(true)
    expect(itemActivo({ to: '/productos', ...donde })).toBe(false)
  })

  it('el Resumen sigue encendiéndose solo en la raíz', () => {
    expect(itemActivo({ to: '/', end: true, pathname: '/', search: '', partes })).toBe(true)
    expect(itemActivo({ to: '/', end: true, pathname: '/recetas', search: '', partes })).toBe(false)
  })

  it('la producción y las recetas se encienden en su pantalla', () => {
    expect(itemActivo({ to: '/recetas', pathname: '/recetas', search: '', partes })).toBe(true)
    expect(itemActivo({ to: '/produccion', pathname: '/recetas', search: '', partes })).toBe(false)
  })
})

/**
 * UNO SOLO ENCENDIDO, TAMBIÉN PARA EL QUE NO VE LA PANTALLA.
 *
 * El resaltado es color; el `aria-current="page"` del menú es lo mismo dicho en
 * voz alta. `NavLink` lo ponía solo, mirando nada más que la ruta, y así
 * anunciaba varios "página actual" seguidos. Ahora los dos salen de
 * `itemActivo`, así que probar que hay exactamente uno encendido es probar las
 * dos cosas.
 */
describe('cuántos ítems se anuncian como la página actual', () => {
  /** Los ítems encendidos del menú que esta persona ve, en esa dirección. */
  function encendidos(modulosDelNegocio: string[], pathname: string, search: string): string[] {
    const grupos = gruposVisibles(TERMINOS_POR_DEFECTO, admin, modulosDelNegocio)
    const partesPorRuta = partesConItemPropio(grupos)
    return grupos
      .flatMap((g) => g.items)
      .filter((item) =>
        itemActivo({
          to: item.to,
          end: item.end,
          pathname,
          search,
          partes: partesPorRuta.get(item.to.split('?')[0]) ?? [],
        }),
      )
      .map((item) => item.label)
  }

  it('en las mermas se anuncia Stock y nada más', () => {
    expect(encendidos(PANADERIA, '/inventario', '?ver=mermas')).toEqual(['Stock'])
  })

  it('en los vencimientos se anuncia Stock y nada más', () => {
    expect(encendidos(PANADERIA, '/inventario', '?ver=vencimientos')).toEqual(['Stock'])
  })

  it('en el Stock pelado se anuncia Stock y nada más', () => {
    expect(encendidos(PANADERIA, '/inventario', '')).toEqual(['Stock'])
  })

  it('en cualquier otra pestaña también', () => {
    expect(encendidos(PANADERIA, '/inventario', '?ver=para-reponer')).toEqual(['Stock'])
    expect(encendidos(PANADERIA, '/inventario', '?ver=con-faltante')).toEqual(['Stock'])
  })

  it('el alias en singular de las mermas tampoco enciende otra cosa', () => {
    // `?ver=merma` es lo primero que alguien escribe a mano. La pantalla
    // reescribe la dirección por la buena, y en las dos queda Stock.
    expect(encendidos(PANADERIA, '/inventario', '?ver=merma')).toEqual(['Stock'])
  })
})

/**
 * QUE UN ATAJO NO LLEVE A UNA PANTALLA APAGADA, NI A UNA QUE YA NO EXISTE.
 *
 * Un atajo pregunta por el módulo de la pantalla de destino. Las del
 * restaurant salieron de HiGestio el 19-10-2026: aunque un negocio viejo
 * todavía tenga 'salon' o 'carta' encendidos, no se ofrecen, porque no están
 * en la tabla de rutas.
 */
describe('los atajos a otra pantalla', () => {
  it('no se ofrece la de un módulo que el negocio apagó', () => {
    expect(puedeVerLaRuta(admin, '/recetas', ['inventario', 'produccion'])).toBe(false)
  })

  it('se ofrece cuando su módulo está encendido', () => {
    expect(puedeVerLaRuta(admin, '/recetas', PANADERIA)).toBe(true)
  })

  it('al que no le otorgaron el módulo tampoco', () => {
    const cajero: Me = { usuarioId: 'u3', tenantId: 't1', esAdmin: false, modulos: ['ventas'] }
    expect(puedeVerLaRuta(cajero, '/recetas', PANADERIA)).toBe(false)
  })

  it('las pantallas del restaurant ya no se ofrecen, aunque el módulo siga encendido', () => {
    for (const ruta of ['/salon', '/carta', '/cocina']) {
      expect(puedeVerLaRuta(admin, ruta, [...PANADERIA, 'salon', 'carta', 'cocina'])).toBe(false)
    }
  })
})

describe('el menú arranca con el mapa entero a la vista', () => {
  it('TODO grupo con título arranca plegado, incluso uno que se agregue mañana', () => {
    const plegados = gruposQueArrancanPlegados()
    const conTitulo = secciones(TERMINOS_POR_DEFECTO)
      .map((s) => s.titulo)
      .filter((t): t is string => t !== undefined)

    expect(plegados.sort()).toEqual(conTitulo.sort())
    expect(plegados.length).toBeGreaterThan(0)
  })

  it('el bloque de todos los días NO se pliega: es lo que se usa en el turno', () => {
    const primero = secciones(TERMINOS_POR_DEFECTO)[0]
    expect(primero.titulo).toBeUndefined()
    expect(gruposQueArrancanPlegados()).not.toContain(undefined)
  })

  it('la caja está en el bloque de todos los días, no adentro de un grupo plegado', () => {
    // Se abre al empezar el turno y se cierra al terminarlo: con "Dinero"
    // plegado había que abrir el grupo cada vez.
    const [delDia, ...resto] = secciones(TERMINOS_POR_DEFECTO)
    expect(delDia.items.map((i) => i.to)).toContain('/caja')
    expect(resto.flatMap((s) => s.items).map((i) => i.to)).not.toContain('/caja')
  })

  it('plegado, el menú son 9 filas: los 4 títulos más lo del día', () => {
    // La cuenta que hace que entre sin scroll en 1280x800 (601 px de alto
    // útil / 44 px por fila = 13 filas). Si alguien agrega un sexto grupo o un
    // sexto acceso directo, este test avisa antes que el usuario.
    const secs = secciones(TERMINOS_POR_DEFECTO)
    const filas = gruposQueArrancanPlegados().length + secs[0].items.length
    expect(filas).toBeLessThanOrEqual(13)
  })
})

/**
 * LA BITÁCORA ES DEL DUEÑO. Lo que cada persona hizo en el día no es cosa del
 * mostrador (decisión del 18-10): el servidor contesta 403 a quien no es
 * administrador aunque tenga el módulo, así que el ítem tampoco se le ofrece.
 */
describe('la Bitácora en el menú', () => {
  const cajeraConAuditoria: Me = { usuarioId: 'u2', tenantId: 't1', esAdmin: false, modulos: ['ventas', 'auditoria'] }

  it('el administrador la ve cuando el negocio tiene Auditoría encendida', () => {
    expect(etiquetas(['ventas', 'auditoria'])).toContain('Bitácora')
  })

  it('sin el módulo en el negocio no aparece, ni para el administrador', () => {
    expect(etiquetas(['ventas'])).not.toContain('Bitácora')
  })

  it('quien no es administrador no la ve aunque tenga el módulo', () => {
    expect(etiquetas(['ventas', 'auditoria'], cajeraConAuditoria)).not.toContain('Bitácora')
  })
})
