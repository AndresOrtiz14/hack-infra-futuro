import { describe, expect, it } from 'vitest'
import { avisoModuloDelNegocio, avisoSinPermiso, puedeBajarElExcelDeVentas, puedeVer, puedeVerLaRuta, rutaInicial } from './permisos'
import { gruposVisibles } from './menu'
import { TERMINOS_POR_DEFECTO } from './terminologia'
import { pasosPendientes, pasosQuePuedeHacer } from './primeros-pasos'
import { destinoAlEntrar } from './preguntas-del-alta'
import type { Me } from '../api/types'

const persona = (esAdmin: boolean, modulos: string[]): Me =>
  ({ esAdmin, modulos }) as unknown as Me

/**
 * EL LIBRO DE COMPRA Y VENTA ES SU PROPIO PERMISO, no el de Reportes.
 *
 * Desde que el servidor pide `libro_iva` ruta por ruta, quien entra a Reportes
 * con el permiso de reportes y sin el del libro se comía un "no tienes acceso"
 * al apretar Descargar. La pantalla ahora pregunta lo mismo que el servidor.
 */
describe('Quién puede bajar los libros para el contador', () => {
  const delNegocio = ['reportes', 'libro_iva']

  it('el dueño sí', () => {
    expect(puedeVer(persona(true, []), 'libro_iva', delNegocio)).toBe(true)
  })

  it('el empleado con el permiso del libro sí', () => {
    expect(puedeVer(persona(false, ['reportes', 'libro_iva']), 'libro_iva', delNegocio)).toBe(true)
  })

  it('el empleado que solo tiene reportes NO, para que no vea un botón que le va a decir que no', () => {
    expect(puedeVer(persona(false, ['reportes']), 'libro_iva', delNegocio)).toBe(false)
  })

  it('si el negocio no tiene el módulo, no lo ve ni el dueño', () => {
    expect(puedeVer(persona(true, []), 'libro_iva', ['reportes'])).toBe(false)
  })
})

describe('avisoSinPermiso', () => {
  it('dice por qué rebotó y a quién pedírselo, con el nombre de la pantalla', () => {
    expect(avisoSinPermiso('/caja', 'Caja')).toBe(
      'No tienes permiso para entrar a Caja. Pídele al administrador que te lo dé en Usuarios.',
    )
  })

  it('sin nombre conocido, igual lo dice', () => {
    expect(avisoSinPermiso('/notas-credito')).toContain('No tienes permiso para entrar a esa pantalla')
  })

  it('la raíz no avisa: el cajero sin Resumen cae ahí cada mañana sin haber tocado nada', () => {
    expect(avisoSinPermiso('/', 'Resumen')).toBeNull()
  })

  it('en una pantalla solo del administrador no manda a pedir un permiso que no existe', () => {
    // Usuarios no se otorga con una casilla: o eres administrador, o no entras.
    // Y mandarlo a pedirlo "en Usuarios" era mandarlo justo a donde no puede.
    const aviso = avisoSinPermiso('/usuarios', 'Usuarios', true)
    expect(aviso).toBe('Solo el administrador puede entrar a Usuarios.')
    expect(aviso).not.toContain('Pídele')
  })
})

// Auditoría 19-10: el perfil "Vender y cobrar" se bajaba un año de ventas.
describe('el Excel de las ventas', () => {
  it('no es del perfil Vender y cobrar; sí de quien ve el Resumen o Reportes, y del administrador', () => {
    expect(puedeBajarElExcelDeVentas(persona(false, ['ventas', 'tesoreria', 'clientes']))).toBe(false)
    expect(puedeBajarElExcelDeVentas(persona(false, ['ventas', 'dashboard']))).toBe(true)
    expect(puedeBajarElExcelDeVentas(persona(false, ['reportes']))).toBe(true)
    expect(puedeBajarElExcelDeVentas(persona(true, []))).toBe(true)
  })
})

/**
 * EL NEGOCIO TAMBIÉN DECIDE A DÓNDE SE ENTRA (24-10-2026).
 *
 * Desde que el servidor no deja entrar ni al administrador a lo que el negocio
 * apagó o no tiene en su plan, el router tampoco: entrar por un enlace guardado
 * dejaba la pantalla llena de errores.
 */
describe('lo que el negocio no tiene', () => {
  it('el Excel de ventas no se ofrece si Reportes no está en el negocio, aunque la persona lo tenga', () => {
    // El Resumen siempre está; el que entra con Reportes y sin Resumen, no.
    expect(puedeBajarElExcelDeVentas(persona(false, ['reportes']), ['dashboard', 'ventas'])).toBe(false)
    expect(puedeBajarElExcelDeVentas(persona(false, ['reportes']), ['dashboard', 'ventas', 'reportes'])).toBe(true)
  })

  it('la primera pantalla salta lo que el negocio apagó', () => {
    const encargado = persona(false, ['tesoreria', 'gastos'])
    expect(rutaInicial(encargado, ['dashboard', 'ventas', 'gastos'])).toBe('/gastos')
    expect(rutaInicial(encargado)).toBe('/caja')
  })

  it('el aviso no manda a pedir a Usuarios lo que es del negocio', () => {
    const aviso = avisoModuloDelNegocio('/reportes', 'Reportes')
    expect(aviso).toBe(
      'Reportes no está disponible en tu negocio: está apagado o no viene en tu plan. El administrador lo ve en Configuración, en la pestaña Módulos.',
    )
    expect(aviso).not.toContain('Usuarios')
    expect(avisoModuloDelNegocio('/', 'Resumen')).toBeNull()
  })
})

/**
 * EL NEGOCIO QUE NO LLEVA STOCK SIGUE TENIENDO PRODUCTOS (revisión del
 * 24-10-2026). El alta "Otro" deja Stock apagado; el servidor deja cargar
 * productos y cambiar precios con Stock o con Configuración, y acá se pedía
 * solo Stock: se iban del menú, Primeros pasos escondía "Carga tus productos"
 * y "Tengo un Excel" rebotaba al entrar a subirlo.
 */
describe('Productos y Cambiar precios sin Stock', () => {
  const SIN_STOCK = ['dashboard', 'ventas', 'tesoreria', 'clientes', 'config']
  const dueno = persona(true, [])

  it('el administrador los ve en el menú', () => {
    const rutas = gruposVisibles(TERMINOS_POR_DEFECTO, dueno, SIN_STOCK).flatMap((s) => s.items.map((i) => i.to))
    expect(rutas).toContain('/productos')
    expect(rutas).toContain('/precio-del-dia')
    // Stock sigue apagado: lo que se abre es el catálogo, no el stock.
    expect(rutas).not.toContain('/inventario')
  })

  it('el administrador entra a las dos pantallas, también a subir su Excel', () => {
    expect(puedeVerLaRuta(dueno, '/productos', SIN_STOCK)).toBe(true)
    expect(puedeVerLaRuta(dueno, '/precio-del-dia', SIN_STOCK)).toBe(true)
    expect(destinoAlEntrar(false, 'excel')).toBe('/productos?subir=1')
  })

  it('Primeros pasos le ofrece cargar sus productos', () => {
    const pasos = pasosQuePuedeHacer(
      pasosPendientes({ productos: 0, ventas: 0, rutNegocio: null, rutConfirmado: false, emiteConSii: false }),
      (ruta) => puedeVerLaRuta(dueno, ruta, SIN_STOCK),
    )
    expect(pasos.map((p) => p.clave)).toContain('productos')
  })

  it('el cajero sin Stock otorgado sigue sin tocar el catálogo', () => {
    const cajero = persona(false, ['ventas'])
    expect(puedeVerLaRuta(cajero, '/productos', [...SIN_STOCK, 'inventario'])).toBe(false)
    const rutas = gruposVisibles(TERMINOS_POR_DEFECTO, cajero, [...SIN_STOCK, 'inventario']).flatMap((s) =>
      s.items.map((i) => i.to),
    )
    expect(rutas).not.toContain('/productos')
  })
})

/**
 * RECARGAS SE ANOTA CON VENDER (#36 de la lista del 29-11). La cajera tiene
 * Vender y no Recargas: ahora ve la pantalla para anotar, si el negocio tiene
 * Recargas encendido. Administrarlas sigue siendo de Recargas.
 */
describe('la cajera anota recargas con el permiso de Vender', () => {
  const cajera = persona(false, ['ventas', 'tesoreria', 'clientes'])
  const conRecargas = ['ventas', 'tesoreria', 'clientes', 'servicios_terceros']

  it('con Recargas encendido, ve la pantalla y el ítem del menú', () => {
    expect(puedeVerLaRuta(cajera, '/servicios', conRecargas)).toBe(true)
    const rutas = gruposVisibles(TERMINOS_POR_DEFECTO, cajera, conRecargas).flatMap((s) => s.items.map((i) => i.to))
    expect(rutas).toContain('/servicios')
  })

  it('con Recargas apagado, no la ve aunque tenga Vender', () => {
    const sinRecargas = ['ventas', 'tesoreria', 'clientes']
    expect(puedeVerLaRuta(cajera, '/servicios', sinRecargas)).toBe(false)
    const rutas = gruposVisibles(TERMINOS_POR_DEFECTO, cajera, sinRecargas).flatMap((s) => s.items.map((i) => i.to))
    expect(rutas).not.toContain('/servicios')
  })

  it('sin Vender ni Recargas, tampoco; y administrar sigue siendo solo de Recargas', () => {
    expect(puedeVerLaRuta(persona(false, ['inventario']), '/servicios', conRecargas)).toBe(false)
    expect(puedeVer(cajera, 'servicios_terceros', conRecargas)).toBe(false)
  })
})
