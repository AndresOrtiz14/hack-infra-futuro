import { describe, expect, it } from 'vitest'
import type { Me } from '../api/types'
import { gruposVisibles } from './menu'
import { puedeVer, rutaInicial } from './permisos'
import {
  PERFILES,
  calzaCon,
  datosParaPasarle,
  partirDe,
  perfilDelUsuario,
  permisosDelPerfil,
  seccionesParaElegir,
} from './perfiles-de-usuario'
import { TERMINOS_POR_DEFECTO } from './terminologia'

/** Todas las claves del catálogo del servidor (`shared/domain/catalogo-modulos.ts`), el 24-10-2026. */
const CATALOGO_COMPLETO = [
  'ventas',
  'promociones',
  'encargos',
  'servicios_terceros',
  'envases_retornables',
  'tesoreria',
  'clientes',
  'cuenta_corriente',
  'fiscal',
  'notas_credito',
  'remitos',
  'libro_iva',
  'gastos',
  'inventario',
  'vencimientos',
  'traspasos',
  'produccion',
  'recetas',
  'pedidos',
  'dashboard',
  'reportes',
  'auditoria',
  'config',
]

/** Desde el 24-10-2026 no queda nada a medio construir: el servidor lo ofrece todo. */
const CATALOGO = CATALOGO_COMPLETO

/** Un almacén: vende, tiene caja, clientes, stock y fiado. */
const ALMACEN = ['dashboard', 'ventas', 'clientes', 'inventario', 'tesoreria', 'cuenta_corriente', 'config']

const usuario = (permisos: { esAdmin: boolean; modulos: string[] }): Me => ({
  usuarioId: 'u1',
  tenantId: 't1',
  ...permisos,
})

describe('Vender y cobrar', () => {
  it('es el punto de venta, la caja y los clientes, sin configuración ni Resumen', () => {
    const { esAdmin, modulos } = permisosDelPerfil('vender', CATALOGO)
    expect(esAdmin).toBe(false)
    expect(modulos).toEqual(['ventas', 'tesoreria', 'clientes'])
  })

  it('O8-CA1: al entrar cae en el punto de venta, y ve la caja', () => {
    const cajero = usuario(permisosDelPerfil('vender', CATALOGO, ALMACEN))
    // Sin el Resumen, la primera pantalla que puede ver es la de vender.
    expect(rutaInicial(cajero)).toBe('/pos')
    const rutas = gruposVisibles(TERMINOS_POR_DEFECTO, cajero, ALMACEN).flatMap((g) => g.items.map((i) => i.to))
    expect(rutas).toEqual(expect.arrayContaining(['/pos', '/caja', '/clientes']))
    expect(rutas).not.toContain('/configuracion')
    expect(puedeVer(cajero, 'config', ALMACEN)).toBe(false)
  })

  it('suma lo que en el rubro es vender, solo si el negocio lo tiene encendido', () => {
    // El almacén cobra lo fiado; no toma encargos.
    expect(permisosDelPerfil('vender', CATALOGO, ALMACEN).modulos).toEqual([
      'ventas',
      'tesoreria',
      'clientes',
      'cuenta_corriente',
    ])
    // En la panadería se cobra la seña del encargo, pero no se produce.
    const panaderia = [...ALMACEN, 'encargos', 'produccion']
    expect(permisosDelPerfil('vender', CATALOGO, panaderia).modulos).toContain('encargos')
    expect(permisosDelPerfil('vender', CATALOGO, panaderia).modulos).not.toContain('produccion')
  })

  it('no manda claves que el servidor no conoce: una sola hace fallar la creación', () => {
    expect(permisosDelPerfil('vender', ['ventas', 'clientes'], ['encargos']).modulos).toEqual(['ventas', 'clientes'])
  })
})

describe('Encargado', () => {
  it('es todo menos la configuración y los usuarios', () => {
    const { esAdmin, modulos } = permisosDelPerfil('encargado', CATALOGO, ALMACEN)
    expect(esAdmin).toBe(false)
    expect(modulos).not.toContain('config')
    // La pestaña SII es configuración: el emisor, el certificado y los folios.
    expect(modulos).not.toContain('fiscal')
    expect(modulos).toHaveLength(CATALOGO.length - 2)
    const encargado = usuario({ esAdmin, modulos })
    expect(puedeVer(encargado, 'dashboard', ALMACEN)).toBe(true)
    expect(puedeVer(encargado, 'inventario', ALMACEN)).toBe(true)
    expect(puedeVer(encargado, 'config', ALMACEN)).toBe(false)
  })
})

describe('con el catálogo que ofrece el servidor', () => {
  it('ningún perfil cuenta con claves que el servidor no ofreció', () => {
    // Una clave que el servidor no ofreció no se manda: los perfiles se arman
    // con lo que llegó, no con una lista fija que puede quedar vieja.
    const sinEnvases = CATALOGO.filter((clave) => clave !== 'envases_retornables')
    for (const { id } of PERFILES) {
      const { modulos } = permisosDelPerfil(id, sinEnvases, [...ALMACEN, 'encargos'], CATALOGO_COMPLETO)
      expect(modulos.filter((clave) => !sinEnvases.includes(clave))).toEqual([])
    }
  })

  it('Vender y cobrar no depende de nada en construcción', () => {
    expect(permisosDelPerfil('vender', CATALOGO, ALMACEN).modulos).toEqual(
      permisosDelPerfil('vender', CATALOGO_COMPLETO, ALMACEN).modulos,
    )
  })
})

describe('Administrador', () => {
  it('es administrador: entra a todo sin repartir módulos', () => {
    expect(permisosDelPerfil('administrador', CATALOGO)).toEqual({ esAdmin: true, modulos: [] })
  })
})

describe('Elegir a mano', () => {
  it('manda lo marcado, sin repetidos y solo lo que existe', () => {
    expect(permisosDelPerfil('a_mano', CATALOGO, ALMACEN, ['ventas', 'ventas', 'inventada']).modulos).toEqual([
      'ventas',
    ])
  })

  it('ofrece solo las secciones que el negocio tiene encendidas', () => {
    const catalogo = CATALOGO.map((clave) => ({ clave }))
    expect(seccionesParaElegir(catalogo, ALMACEN).map((m) => m.clave)).toEqual([
      'ventas',
      'tesoreria',
      'clientes',
      'cuenta_corriente',
      'inventario',
      'dashboard',
      'config',
    ])
    // Solo los Envases son del negocio y no de la persona.
    expect(seccionesParaElegir(catalogo, undefined)).toHaveLength(CATALOGO.length - 1)
  })

  it('no ofrece lo que es del negocio y no de la persona, aunque esté encendido', () => {
    // Los Envases se ven si el NEGOCIO los tiene: desmarcarlos en una persona
    // no le cambia nada, y la casilla confundía.
    const catalogo = CATALOGO.map((clave) => ({ clave }))
    const claves = seccionesParaElegir(catalogo, [...ALMACEN, 'envases_retornables']).map((m) => m.clave)
    expect(claves).not.toContain('envases_retornables')
    expect(claves).toContain('tesoreria')
  })

  it('Reportes se ofrece por persona: trae el tablero del Resumen', () => {
    // Desde el 24-10-2026 `/reportes/avanzado` pide Reportes, y un cajero con
    // solo el Resumen no ve esas tarjetas.
    const catalogo = CATALOGO.map((clave) => ({ clave }))
    const claves = seccionesParaElegir(catalogo, [...ALMACEN, 'reportes']).map((m) => m.clave)
    expect(claves).toContain('reportes')
  })
})

describe('datosParaPasarle', () => {
  it('arma lo que se copia: dirección, usuario y clave, con el primer nombre', () => {
    expect(
      datosParaPasarle({
        nombre: 'María José Soto',
        direccion: 'https://donclaudio.higestio.com',
        usuario: 'maria.jose',
        clave: 'panconpalta',
      }),
    ).toBe(
      [
        'Hola María, estos son tus datos para entrar a HiGestio:',
        'Dirección: https://donclaudio.higestio.com',
        'Usuario: maria.jose',
        'Clave: panconpalta',
        'Cuando entres, cámbiala en tu nombre, arriba a la derecha, en "Cambiar mi clave".',
      ].join('\n'),
    )
  })
})

describe('el perfil que se muestra en la lista, en vez de "Usuario"', () => {
  const comoQuedo = (perfil: 'vender' | 'encargado' | 'administrador', encendidos = ALMACEN) => {
    const p = permisosDelPerfil(perfil, CATALOGO, encendidos)
    return { esAdmin: p.esAdmin, modulosPermitidos: p.modulos }
  }

  it('el que se creó con cada perfil se ve con ese mismo nombre', () => {
    expect(perfilDelUsuario(comoQuedo('vender'), CATALOGO, ALMACEN)).toBe('Vender y cobrar')
    expect(perfilDelUsuario(comoQuedo('encargado'), CATALOGO, ALMACEN)).toBe('Encargado')
    expect(perfilDelUsuario(comoQuedo('administrador'), CATALOGO, ALMACEN)).toBe('Administrador')
  })

  it('el de vender en una panadería, con los encargos, sigue siendo Vender y cobrar', () => {
    const panaderia = [...ALMACEN, 'encargos', 'produccion', 'recetas']
    expect(perfilDelUsuario(comoQuedo('vender', panaderia), CATALOGO, panaderia)).toBe('Vender y cobrar')
  })

  it('el que tiene secciones sueltas se dice como es: Permisos a mano', () => {
    expect(perfilDelUsuario({ esAdmin: false, modulosPermitidos: ['ventas', 'inventario'] }, CATALOGO, ALMACEN)).toBe(
      'Permisos a mano',
    )
    expect(perfilDelUsuario({ esAdmin: false, modulosPermitidos: [] }, CATALOGO, ALMACEN)).toBe('Permisos a mano')
  })

  it('un encargado al que se le dio el SII ya no es Encargado', () => {
    const conSii = comoQuedo('encargado')
    expect(
      perfilDelUsuario({ ...conSii, modulosPermitidos: [...conSii.modulosPermitidos, 'fiscal'] }, CATALOGO, ALMACEN),
    ).toBe('Permisos a mano')
  })

  it('sin el catálogo no adivina, salvo al administrador', () => {
    expect(perfilDelUsuario(comoQuedo('vender'), null)).toBe('')
    expect(perfilDelUsuario({ esAdmin: true, modulosPermitidos: [] }, null)).toBe('Administrador')
  })
})

describe('partir de un perfil en Permisos', () => {
  const visibles = ['ventas', 'tesoreria', 'clientes', 'inventario', 'compras']

  it('deja marcadas solo las elegidas entre las que se ven', () => {
    expect(partirDe(['inventario', 'compras'], visibles, ['ventas', 'tesoreria']).sort()).toEqual(
      ['tesoreria', 'ventas'],
    )
  })

  it('no toca lo que no se ve: guardar manda solo la diferencia', () => {
    // `merma` no se muestra (no cambia nada por persona): ni Ninguno la saca.
    expect(partirDe(['envases_retornables', 'ventas'], visibles, [])).toEqual(['envases_retornables'])
    expect(partirDe(['envases_retornables'], visibles, visibles).sort()).toEqual([...visibles, 'envases_retornables'].sort())
  })

  it('una elegida que no se ve no se marca', () => {
    expect(partirDe([], visibles, ['config'])).toEqual([])
  })

  // #155 de la lista del 29-11: el que pasaba a Encargado desde Permisos
  // recibía solo lo encendido ese día.
  it('partir de Encargado marca también lo apagado: así recibe lo que se encienda después', () => {
    const encargado = permisosDelPerfil('encargado', CATALOGO, ALMACEN).modulos
    const visiblesDelAlmacen = seccionesParaElegir(CATALOGO.map((clave) => ({ clave })), ALMACEN).map((m) => m.clave)
    const cajero = permisosDelPerfil('vender', CATALOGO, ALMACEN).modulos

    const quedo = partirDe(cajero, visiblesDelAlmacen, encargado, { tambienLasQueNoSeVen: true })

    // El negocio enciende Encargos después: el encargado ya lo tiene, como el administrador.
    expect(quedo).toContain('encargos')
    expect([...quedo].sort()).toEqual([...encargado].sort())
    expect(perfilDelUsuario({ esAdmin: false, modulosPermitidos: quedo }, CATALOGO, [...ALMACEN, 'encargos'])).toBe(
      'Encargado',
    )
    // Sin la opción, como antes: lo apagado queda como estaba.
    expect(partirDe(cajero, visiblesDelAlmacen, encargado)).not.toContain('encargos')
  })

  // Hallazgo I de la revisión del 30-11: al bajar de Encargado, lo apagado que
  // le dio se quedaba escondido y lo recibía al encenderse.
  it('bajar de Encargado a Vender y cobrar, o a Ninguno, saca también lo apagado', () => {
    const encargado = permisosDelPerfil('encargado', CATALOGO, ALMACEN).modulos
    const visiblesDelAlmacen = seccionesParaElegir(CATALOGO.map((clave) => ({ clave })), ALMACEN).map((m) => m.clave)
    const cajero = permisosDelPerfil('vender', CATALOGO, ALMACEN).modulos
    const eraEncargado = partirDe([], visiblesDelAlmacen, encargado, { tambienLasQueNoSeVen: true })
    expect(eraEncargado).toContain('encargos')

    const bajo = partirDe(eraEncargado, visiblesDelAlmacen, cajero, { sacarDeLasQueNoSeVen: encargado })
    expect(bajo).not.toContain('encargos')
    // El negocio enciende Encargos después: sigue siendo cajero.
    expect(perfilDelUsuario({ esAdmin: false, modulosPermitidos: bajo }, CATALOGO, [...ALMACEN, 'encargos'])).toBe(
      'Vender y cobrar',
    )
    // Ninguno tampoco deja nada del encargado escondido.
    expect(
      partirDe(eraEncargado, visiblesDelAlmacen, [], { sacarDeLasQueNoSeVen: encargado }).filter((m) =>
        encargado.includes(m),
      ),
    ).toEqual([])
  })

  it('lo oculto que no es del encargado sigue sin tocarse al bajar', () => {
    expect(partirDe(['algo_suelto', 'ventas'], ['ventas'], [], { sacarDeLasQueNoSeVen: ['encargos'] })).toEqual([
      'algo_suelto',
    ])
  })

  it('el encargado creado de cero ya nace con lo que el negocio enciende después', () => {
    const { modulos } = permisosDelPerfil('encargado', CATALOGO, ALMACEN)
    expect(modulos).toEqual(expect.arrayContaining(['encargos', 'produccion', 'traspasos']))
  })

  it('sabe cuándo lo marcado es justo un punto de partida', () => {
    expect(calzaCon(['ventas', 'tesoreria', 'envases_retornables'], visibles, ['ventas', 'tesoreria'])).toBe(true)
    expect(calzaCon(['ventas'], visibles, ['ventas', 'tesoreria'])).toBe(false)
    expect(calzaCon([], visibles, [])).toBe(true)
  })
})
