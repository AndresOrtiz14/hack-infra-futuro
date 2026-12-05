import { describe, expect, it } from 'vitest'
import { configuracionDeHoy, rubroDeHoy, traducirClavesModulo } from './claves-de-modulo'
import { MODULO_POR_RUTA } from './permisos'
import { secciones } from './menu'
import { TERMINOS_POR_DEFECTO } from './terminologia'

/**
 * EL CATÁLOGO NUEVO DEL 24-10-2026, DEL LADO DEL NAVEGADOR. Mientras dura un
 * despliegue el front nuevo puede hablar con un servidor de antes: las claves
 * y los rubros viejos no pueden esconder pantallas ni dejar a nadie afuera.
 */
describe('las claves de antes del 24-10-2026', () => {
  it('lo que se juntó pasa al módulo junto, sin repetir', () => {
    expect(traducirClavesModulo(['ventas', 'notas_credito', 'notas_debito', 'rutas', 'merma', 'precio_dia', 'dashboard_avanzado'])).toEqual([
      'ventas',
      'notas_credito',
      'pedidos',
      'inventario',
      'reportes',
    ])
  })

  it('lo que salió se descarta', () => {
    expect(traducirClavesModulo(['ventas', 'caja_completa', 'restriccion_alcohol', 'fraccionamiento', 'venta_por_pack'])).toEqual([
      'ventas',
    ])
  })

  it('los rubros que se juntaron pasan al rubro junto', () => {
    expect(rubroDeHoy('generico')).toBe('almacen')
    expect(rubroDeHoy('verduleria')).toBe('almacen')
    expect(rubroDeHoy('bodega')).toBe('distribuidora')
    expect(rubroDeHoy('botilleria')).toBe('botilleria')
  })

  it('con un servidor de antes, la caja con banco se lee del módulo Caja completa', () => {
    const deAntes = configuracionDeHoy({ rubro: 'verduleria', modulosActivos: ['ventas', 'tesoreria', 'caja_completa'] })
    expect(deAntes).toMatchObject({ rubro: 'almacen', modulosActivos: ['ventas', 'tesoreria'], cajaConBanco: true })
  })

  it('con el servidor nuevo, manda el ajuste que trae', () => {
    expect(configuracionDeHoy({ rubro: 'almacen', modulosActivos: ['ventas'], cajaConBanco: false }).cajaConBanco).toBe(false)
    expect(configuracionDeHoy({ rubro: 'almacen', modulosActivos: ['ventas'], cajaConBanco: true }).cajaConBanco).toBe(true)
  })
})

describe('las pantallas con el catálogo nuevo', () => {
  const delMenu = (ruta: string) =>
    secciones(TERMINOS_POR_DEFECTO)
      .flatMap((s) => s.items)
      .find((i) => i.to === ruta)

  it('cambiar precios es parte de Stock, para todos', () => {
    expect(MODULO_POR_RUTA['/precio-del-dia']).toBe('inventario')
    expect(delMenu('/precio-del-dia')).toMatchObject({ label: 'Cambiar precios', modulo: 'inventario' })
  })

  it('las notas de débito son del módulo de las de crédito, y las rutas del de los pedidos', () => {
    expect(MODULO_POR_RUTA['/notas-debito']).toBe('notas_credito')
    expect(MODULO_POR_RUTA['/rutas']).toBe('pedidos')
    expect(delMenu('/rutas')?.modulo).toBe('pedidos')
  })

  it('para el contador tiene su pantalla y su ítem, con su propio módulo', () => {
    expect(MODULO_POR_RUTA['/contador']).toBe('libro_iva')
    expect(delMenu('/contador')).toMatchObject({ label: 'Para el contador', modulo: 'libro_iva' })
  })

  it('ninguna pantalla pide una clave que ya no existe', () => {
    const viejas = ['notas_debito', 'rutas', 'merma', 'precio_dia', 'dashboard_avanzado', 'caja_completa', 'restriccion_alcohol']
    for (const modulo of Object.values(MODULO_POR_RUTA)) expect(viejas).not.toContain(modulo)
    for (const item of secciones(TERMINOS_POR_DEFECTO).flatMap((s) => s.items)) expect(viejas).not.toContain(item.modulo)
  })
})
