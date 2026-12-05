import { describe, expect, it } from 'vitest'
import type { Me } from '../api/types'
import { TERMINOS_POR_DEFECTO, type Terminos } from './terminologia'
import {
  ANCLAS_DEL_MENU,
  CLAVE_DE_LOS_DATOS_PARA_ENTRAR,
  PARTES,
  RECORRIDO_NUEVO,
  anclaDelMenu,
  anterior,
  avanceEnPorcentaje,
  claveDelRecorrido,
  contextoDelGuion,
  debeOfrecerse,
  empezarDesdeCero,
  enumerar,
  esElPrimerPaso,
  esElUltimoPaso,
  etiquetaDelPaso,
  guardarRecorrido,
  hayDatosParaEntrar,
  huecoDe,
  ladoDeLaHoja,
  leerRecorrido,
  lugarDelGlobo,
  minutosDelRecorrido,
  minutosQueQuedan,
  normalizar,
  partesPara,
  pasoActual,
  resumenDeLosCajones,
  siguiente,
  textoDeLaBienvenida,
  type EstadoDelRecorrido,
  type ParteVisible,
} from './recorrido'

/** Un almacén de todo, con todo encendido: el recorrido entero. */
const ALMACEN_COMPLETO = [
  'dashboard', 'ventas', 'clientes', 'tesoreria', 'gastos', 'notas_credito', 'cuenta_corriente',
  'config', 'reportes', 'inventario', 'fiscal', 'promociones',
]

const DUENO: Me = { usuarioId: 'u-dueno', tenantId: 'n-1', esAdmin: true, modulos: [] }
/** El perfil "Vender y cobrar" de Usuarios: el punto de venta, la caja y los clientes. */
const CAJERO: Me = { usuarioId: 'u-cajero', tenantId: 'n-1', esAdmin: false, modulos: ['ventas', 'tesoreria', 'clientes'] }

function guion(user: Me, modulosActivos: string[] = ALMACEN_COMPLETO, terminos: Terminos = TERMINOS_POR_DEFECTO) {
  return contextoDelGuion({ user, modulosActivos, terminos, conTeclado: true })
}
const partesDe = (user: Me, modulos?: string[]) => partesPara(guion(user, modulos))
const idsDePasos = (partes: ParteVisible[]) => partes.flatMap((p) => p.pasos.map((s) => s.id))
const enCurso = (parte: string, paso: number, hechas: string[] = []): EstadoDelRecorrido => ({
  v: 1,
  estado: 'en_curso',
  parte,
  paso,
  hechas,
})

describe('a cada persona, su recorrido', () => {
  it('al dueño con todo encendido le toca el recorrido entero: diez partes', () => {
    const partes = partesDe(DUENO)
    expect(partes.map((p) => p.id)).toEqual([
      'mapa', 'productos', 'vender', 'caja', 'ventas', 'stock-y-compras', 'fiado', 'gastos-y-reportes', 'equipo', 'negocio',
    ])
    // En el computador con teclado, Vender suma el paso de los atajos.
    expect(partes.map((p) => p.pasos.length)).toEqual([6, 4, 8, 4, 2, 3, 3, 2, 3, 2])
    // 37 pasos de 15 segundos: nueve minutos, no la suma redondeada parte por parte.
    expect(minutosDelRecorrido(partes)).toBe(9)
  })

  it('numera de nuevo las partes y los pasos que quedan', () => {
    const partes = partesDe(CAJERO)
    expect(partes.map((p) => p.numero)).toEqual(partes.map((_, i) => i + 1))
    for (const parte of partes) expect(parte.pasos.map((p) => p.numero)).toEqual(parte.pasos.map((_, i) => i + 1))
  })

  it('al cajero le toca lo suyo, en unos cinco minutos, y sin el Resumen que no ve', () => {
    const partes = partesDe(CAJERO)
    expect(partes.map((p) => p.id)).toEqual(['mapa', 'vender', 'caja', 'ventas'])
    expect(minutosDelRecorrido(partes)).toBe(5)
    expect(idsDePasos(partes)).not.toContain('menu-resumen')
    expect(idsDePasos(partes)).toContain('letra')
  })

  it('el cajero que puede fiar ve también la parte del fiado, y Fiado entre los medios de pago', () => {
    const partes = partesDe({ ...CAJERO, modulos: [...CAJERO.modulos, 'cuenta_corriente'] })
    expect(partes.map((p) => p.id)).toContain('fiado')
    const medios = partes.find((p) => p.id === 'vender')?.pasos.find((p) => p.id === 'pos-medios-de-pago')
    expect(medios?.texto).toMatch(/Fiado\.$/)
  })

  it('al que no fía no se le nombra el fiado, ni en el mostrador', () => {
    const partes = partesDe(CAJERO)
    const medios = partes.find((p) => p.id === 'vender')?.pasos.find((p) => p.id === 'pos-medios-de-pago')
    expect(medios?.texto).toBe('Efectivo, Débito, Crédito o Transferencia.')
    expect(idsDePasos(partes)).not.toContain('fiado-en-el-mostrador')
  })

  it('sin boleta electrónica no se explica el selector de boleta o factura', () => {
    const sinSii = partesDe(DUENO, ALMACEN_COMPLETO.filter((m) => m !== 'fiscal'))
    expect(idsDePasos(sinSii)).not.toContain('pos-documento')
    const cobrar = sinSii.find((p) => p.id === 'vender')?.pasos.find((p) => p.id === 'pos-cobrar')
    expect(cobrar?.texto).toContain('imprimir el comprobante interno')
    expect(cobrar?.texto).not.toContain('boleta')
  })

  it('la merma es parte de Stock (24-10-2026): sin Stock no hay paso de mermas', () => {
    expect(idsDePasos(partesDe(DUENO))).toContain('stock-mermas')
    expect(idsDePasos(partesDe(DUENO, ALMACEN_COMPLETO.filter((m) => m !== 'inventario')))).not.toContain('stock-mermas')
  })

  it('Usuarios es solo del administrador, aunque otro tenga Configuración', () => {
    const conConfig: Me = { usuarioId: 'u-2', tenantId: 'n-1', esAdmin: false, modulos: [...ALMACEN_COMPLETO] }
    const partes = partesDe(conConfig)
    expect(partes.map((p) => p.id)).not.toContain('equipo')
    expect(partes.map((p) => p.id)).toContain('negocio')
  })

  it('una parte que se queda sin pasos no aparece', () => {
    // Sin inventario ni gastos, "Stock y compras" no tiene nada que mostrar.
    const partes = partesDe(DUENO, ALMACEN_COMPLETO.filter((m) => m !== 'inventario' && m !== 'gastos'))
    expect(partes.map((p) => p.id)).not.toContain('stock-y-compras')
    // Productos SÍ: sin Stock igual se cargan y se les cambia el precio (el
    // servidor los abre con Configuración), y lo que se cae es el paso de Stock.
    const productos = partes.find((p) => p.id === 'productos')
    expect(productos?.pasos.map((p) => p.id)).toEqual(['productos-nuevo', 'productos-subir-lista', 'productos-buscar'])
  })

  it('una parte recortada dura menos, y nunca menos de un minuto', () => {
    // Vender tiene siete pasos y dura dos minutos: sin boleta electrónica le
    // quedan seis, y sigue en dos. El mapa del cajero pierde el Resumen y queda en uno.
    const sinSii = partesDe(DUENO, ALMACEN_COMPLETO.filter((m) => m !== 'fiscal'))
    expect(sinSii.find((p) => p.id === 'vender')?.minutos).toBe(2)
    expect(partesDe(CAJERO).find((p) => p.id === 'mapa')?.minutos).toBe(1)
  })

  it('habla con las palabras del negocio', () => {
    const terminos: Terminos = {
      ...TERMINOS_POR_DEFECTO,
      producto: { singular: 'Artículo', plural: 'Artículos', min: 'artículo', pluralMin: 'artículos' },
    }
    const partes = partesPara(guion(DUENO, ALMACEN_COMPLETO, terminos))
    const productos = partes.find((p) => p.id === 'productos')
    expect(productos?.titulo).toBe('Tus artículos')
    expect(productos?.pasos[0].titulo).toBe('Agrega un artículo')
  })

  it('los atajos de teclado se enseñan solo en el computador con teclado', () => {
    const vender = (conTeclado: boolean, enCelular: boolean) =>
      partesPara(
        contextoDelGuion({ user: DUENO, modulosActivos: ALMACEN_COMPLETO, terminos: TERMINOS_POR_DEFECTO, conTeclado, enCelular }),
      ).find((p) => p.id === 'vender')
    expect(vender(true, false)?.pasos.find((p) => p.id === 'pos-atajos')?.texto).toContain('F2')
    expect(vender(false, false)?.pasos.some((p) => p.id === 'pos-atajos')).toBe(false)
    // En el celular el panel de los atajos no existe, aunque haya un teclado conectado.
    expect(vender(true, true)?.pasos.some((p) => p.id === 'pos-atajos')).toBe(false)
    // Y el paso de cobrar ya no repite el F2.
    expect(vender(true, false)?.pasos.find((p) => p.id === 'pos-cobrar')?.texto).not.toContain('F2')
  })

  it('en el celular enseña a abrir el menú, y dónde queda la cuenta', () => {
    const celular = partesPara(
      contextoDelGuion({ user: DUENO, modulosActivos: ALMACEN_COMPLETO, terminos: TERMINOS_POR_DEFECTO, enCelular: true }),
    )
    const [mapa] = celular
    // Primero el botón, con el cajón cerrado; después, lo que hay adentro.
    expect(mapa.pasos[0]).toMatchObject({ id: 'menu-abrir', ancla: 'menu-abrir' })
    expect(mapa.pasos[0].enElMenu).toBeFalsy()
    expect(mapa.pasos[1].id).toBe('menu-resumen')
    const cuenta = celular.find((p) => p.id === 'vender')?.pasos.find((p) => p.id === 'pos-cuenta')
    expect(cuenta?.texto).toContain('Ver cuenta y cobrar')
  })

  it('en el computador el menú está a la vista: no hay paso para abrirlo', () => {
    expect(idsDePasos(partesDe(DUENO))).not.toContain('menu-abrir')
    const cuenta = partesDe(DUENO).find((p) => p.id === 'vender')?.pasos.find((p) => p.id === 'pos-cuenta')
    expect(cuenta?.texto).not.toContain('Ver cuenta y cobrar')
  })

  it('en los dos formatos el dueño hace lo mismo de largo', () => {
    const pasos = (enCelular: boolean) =>
      partesPara(
        contextoDelGuion({ user: DUENO, modulosActivos: ALMACEN_COMPLETO, terminos: TERMINOS_POR_DEFECTO, enCelular }),
      ).reduce((s, p) => s + p.pasos.length, 0)
    expect(pasos(true)).toBe(37)
    expect(pasos(false)).toBe(37)
  })

  it('los pasos del menú no cambian de pantalla, y los de las pantallas sí', () => {
    const [mapa, ...resto] = partesDe(DUENO)
    expect(mapa.pasos.every((p) => p.ruta === null)).toBe(true)
    expect(resto.flatMap((p) => p.pasos).every((p) => p.ruta !== null)).toBe(true)
  })
})

describe('los cajones del menú', () => {
  it('cuenta los que ve, con lo de todos los días primero y hasta cuatro por cajón', () => {
    expect(resumenDeLosCajones(guion(DUENO))).toBe(
      'Dinero: tus ventas, gastos, fiado y reportes. Catálogo: productos, stock, clientes y promociones. Papeles: notas de crédito y notas de débito.',
    )
  })

  it('al cajero le cuenta solo los suyos', () => {
    expect(resumenDeLosCajones(guion(CAJERO))).toBe('Dinero: tus ventas. Catálogo: clientes.')
  })

  it('lo que se enciende aparte se nombra con su rótulo del menú', () => {
    const conRubro = resumenDeLosCajones(guion(DUENO, ['ventas', 'encargos', 'produccion']))
    expect(conRubro).toContain('Producción y reparto: producción del día y encargos.')
  })

  it('enumera como se habla', () => {
    expect(enumerar([])).toBe('')
    expect(enumerar(['a'])).toBe('a')
    expect(enumerar(['a', 'b'])).toBe('a y b')
    expect(enumerar(['a', 'b', 'c'])).toBe('a, b y c')
  })
})

describe('los textos del guion', () => {
  /** Todos los textos que puede llegar a leer alguien, con las variantes de cada negocio. */
  const todosLosTextos = () => {
    const contextos = [
      guion(DUENO),
      guion(DUENO, ALMACEN_COMPLETO.filter((m) => m !== 'fiscal' && m !== 'cuenta_corriente')),
      guion(CAJERO),
      contextoDelGuion({ user: DUENO, modulosActivos: ALMACEN_COMPLETO, terminos: TERMINOS_POR_DEFECTO, conTeclado: false }),
    ]
    return contextos.flatMap((c) => {
      const partes = partesPara(c)
      return [
        ...partes.map((p) => ({ tipo: 'parte', texto: p.titulo })),
        ...partes.flatMap((p) => p.pasos.flatMap((s) => [{ tipo: 'titulo', texto: s.titulo }, { tipo: 'texto', texto: s.texto }])),
        { tipo: 'texto', texto: textoDeLaBienvenida(partes, c.t) },
      ]
    })
  }

  it('no llevan guiones de ningún largo', () => {
    // La regla de la casa: ni "-" ni "—" en lo que ve el comerciante.
    expect(todosLosTextos().filter((t) => /[-‐‑‒–—―]/.test(t.texto))).toEqual([])
  })

  it('no llevan emojis', () => {
    expect(todosLosTextos().filter((t) => /\p{Extended_Pictographic}/u.test(t.texto))).toEqual([])
  })

  it('hablan de tú, en chileno, nunca de vos', () => {
    // Con `u` y sin `\b`: el `\b` de siempre no ve la tilde como parte de la palabra.
    const voseo =
      /(?<!\p{L})(tenés|podés|querés|sabés|sos|buscá|tocá|escribí|elegí|anotá|cerrá|abrí|mirá|contá|pasá|cargá|subí|vení|hacé|decí|empezá)(?!\p{L})/iu
    expect(todosLosTextos().filter((t) => voseo.test(t.texto))).toEqual([])
  })

  it('los textos terminan en punto y los títulos no', () => {
    const textos = todosLosTextos()
    expect(textos.filter((t) => t.tipo === 'texto' && !t.texto.endsWith('.'))).toEqual([])
    expect(textos.filter((t) => t.tipo !== 'texto' && t.texto.endsWith('.'))).toEqual([])
  })

  it('son cortos: se leen parado en el mostrador', () => {
    const largos = todosLosTextos().filter((t) => t.texto.split(/\s+/).length > (t.tipo === 'texto' ? 32 : 9))
    // La bienvenida es la única que se lee sentado, antes de empezar.
    expect(largos.filter((t) => !t.texto.startsWith('Son '))).toEqual([])
  })
})

/**
 * CADA ANCLA DEL GUION EXISTE EN UNA PANTALLA.
 *
 * El recorrido señala elementos por su `data-recorrido`. Si alguien renombra o
 * saca uno, el paso se queda sin agujero y el globo va al centro: no se rompe,
 * pero explica algo que ya no está señalado. Este test lee el código de verdad,
 * igual que `navegacion.test.ts`, y lo dice antes de que llegue a producción.
 */
const FUENTES = import.meta.glob<string>('/src/**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })
const PANTALLAS = Object.entries(FUENTES).filter(([archivo]) => !archivo.includes('.test.'))

/**
 * Las anclas escritas en el código: `data-recorrido="x"`, o lo que puede dar un
 * `data-recorrido={cond ? 'x' : undefined}` (el texto justo después de `?` o
 * de `:`; lo que se compara, como `p.id === 'sii'`, no es un ancla).
 */
function anclasEscritas(): Set<string> {
  const anclas = new Set<string>()
  for (const [, codigo] of PANTALLAS) {
    for (const m of codigo.matchAll(/data-recorrido=(?:"([^"]+)"|\{([^}]*)\})/g)) {
      if (m[1] !== undefined) anclas.add(m[1])
      else for (const s of (m[2] ?? '').matchAll(/[?:]\s*(?:'([^']+)'|"([^"]+)")/g)) anclas.add(s[1] ?? s[2])
    }
  }
  return anclas
}

const anclasDelGuion = () =>
  PARTES.flatMap((p) => p.pasos.flatMap((s) => [s.ancla, ...(s.tambien ?? [])])).filter((a): a is string => a !== null)

describe('las anclas del recorrido', () => {
  it('lee el código de verdad (si no, pasaría sin mirar nada)', () => {
    expect(Object.keys(FUENTES)).toContain('/src/components/AppLayout.tsx')
    expect(Object.keys(FUENTES)).toContain('/src/pages/POS.tsx')
  })

  it('cada ancla del guion está escrita en alguna pantalla, o la pone el menú', () => {
    const escritas = anclasEscritas()
    const delMenu = new Set(Object.values(ANCLAS_DEL_MENU))
    // Las del menú las pone `AppLayout` al dibujar cada ítem.
    expect(FUENTES['/src/components/AppLayout.tsx']).toContain('anclaDelMenu(')
    expect(anclasDelGuion().filter((a) => !escritas.has(a) && !delMenu.has(a))).toEqual([])
  })

  it('no queda ningún ancla suelta que el guion no use', () => {
    const delGuion = new Set(anclasDelGuion())
    expect([...anclasEscritas()].filter((a) => !delGuion.has(a))).toEqual([])
  })

  it('ninguna va en un componente que no la pasa al HTML', () => {
    // `Card`, `PageHeader` y compañía reciben sus props con nombre: un
    // `data-recorrido` ahí se pierde en silencio y el ancla no existe.
    const traga = /<(Card|PageHeader|EmptyState|Field|Badge|Modal|Loading|Metric|Indicador)\b[^<>]*data-recorrido/
    expect(PANTALLAS.filter(([, codigo]) => traga.test(codigo)).map(([archivo]) => archivo)).toEqual([])
  })

  it('el menú señala Resumen, Vender y Caja', () => {
    expect(anclaDelMenu('/')).toBe('menu-resumen')
    expect(anclaDelMenu('/pos')).toBe('menu-vender')
    expect(anclaDelMenu('/caja')).toBe('menu-caja')
    expect(anclaDelMenu('/ventas')).toBeUndefined()
  })

  it('los ids de los pasos no se repiten', () => {
    const ids = PARTES.flatMap((p) => p.pasos.map((s) => s.id))
    expect(new Set(ids).size).toBe(ids.length)
  })
})

describe('por dónde iba cada persona', () => {
  /** Un localStorage de mentira, que se puede romper a propósito. */
  function almacen(inicial: Record<string, string> = {}, roto = false) {
    const datos = { ...inicial }
    return {
      datos,
      getItem: (k: string) => {
        if (roto) throw new Error('SecurityError')
        return datos[k] ?? null
      },
      setItem: (k: string, v: string) => {
        if (roto) throw new Error('QuotaExceededError')
        datos[k] = v
      },
    }
  }

  it('se acuerda por negocio y por persona', () => {
    const a = almacen()
    guardarRecorrido(a, 'n-1', 'u-1', enCurso('caja', 2, ['mapa']))
    expect(leerRecorrido(a, 'n-1', 'u-1')).toEqual(enCurso('caja', 2, ['mapa']))
    expect(leerRecorrido(a, 'n-1', 'u-2')).toEqual(RECORRIDO_NUEVO)
    expect(leerRecorrido(a, 'n-2', 'u-1')).toEqual(RECORRIDO_NUEVO)
    expect(Object.keys(a.datos)).toEqual(['gestio.recorrido.n-1.u-1'])
    expect(claveDelRecorrido('n-1', 'u-1')).toBe('gestio.recorrido.n-1.u-1')
  })

  it('sin almacenamiento no rompe: lee nuevo y guardar no falla', () => {
    const roto = almacen({}, true)
    expect(leerRecorrido(roto, 'n', 'u')).toEqual(RECORRIDO_NUEVO)
    expect(() => guardarRecorrido(roto, 'n', 'u', enCurso('mapa', 0))).not.toThrow()
    expect(leerRecorrido(null, 'n', 'u')).toEqual(RECORRIDO_NUEVO)
  })

  it('un valor que no es JSON, o de otra versión, cuenta como nuevo', () => {
    const clave = claveDelRecorrido('n', 'u')
    expect(leerRecorrido(almacen({ [clave]: 'no es json' }), 'n', 'u')).toEqual(RECORRIDO_NUEVO)
    expect(leerRecorrido(almacen({ [clave]: '42' }), 'n', 'u')).toEqual(RECORRIDO_NUEVO)
    expect(leerRecorrido(almacen({ [clave]: JSON.stringify({ ...enCurso('mapa', 0), v: 2 }) }), 'n', 'u')).toEqual(
      RECORRIDO_NUEVO,
    )
    expect(leerRecorrido(almacen({ [clave]: JSON.stringify({ v: 1, estado: 'otro' }) }), 'n', 'u')).toEqual(
      RECORRIDO_NUEVO,
    )
  })

  it('al que dijo "Ahora no" no se le vuelve a ofrecer por una posición mal guardada', () => {
    const clave = claveDelRecorrido('n', 'u')
    const leido = leerRecorrido(almacen({ [clave]: JSON.stringify({ v: 1, estado: 'saltado', paso: -3, hechas: 'x' }) }), 'n', 'u')
    expect(leido).toEqual({ v: 1, estado: 'saltado', parte: null, paso: 0, hechas: [] })
    expect(debeOfrecerse(leido)).toBe(false)
  })

  it('se ofrece solo a quien nunca contestó', () => {
    expect(debeOfrecerse(RECORRIDO_NUEVO)).toBe(true)
    for (const estado of ['saltado', 'en_curso', 'terminado'] as const) {
      expect(debeOfrecerse({ ...RECORRIDO_NUEVO, estado })).toBe(false)
    }
  })

  it('reconoce la tarjeta de los datos para entrar, con la misma clave que ella', () => {
    expect(FUENTES['/src/components/DatosParaEntrar.tsx']).toContain(`'${CLAVE_DE_LOS_DATOS_PARA_ENTRAR}'`)
    expect(hayDatosParaEntrar(almacen({ [CLAVE_DE_LOS_DATOS_PARA_ENTRAR]: JSON.stringify({ empresa: 'sanandres' }) }))).toBe(true)
    expect(hayDatosParaEntrar(almacen({ [CLAVE_DE_LOS_DATOS_PARA_ENTRAR]: JSON.stringify({ correo: 'x' }) }))).toBe(false)
    expect(hayDatosParaEntrar(almacen({ [CLAVE_DE_LOS_DATOS_PARA_ENTRAR]: 'roto' }))).toBe(false)
    expect(hayDatosParaEntrar(almacen())).toBe(false)
    expect(hayDatosParaEntrar(almacen({}, true))).toBe(false)
  })
})

describe('avanzar y retroceder', () => {
  const partes = partesDe(DUENO)

  it('empieza en el primer paso de la primera parte', () => {
    const inicio = empezarDesdeCero(partes)
    expect(inicio).toEqual(enCurso('mapa', 0))
    expect(pasoActual(inicio, partes)?.paso.id).toBe('menu-resumen')
    expect(esElPrimerPaso(inicio, partes)).toBe(true)
  })

  it('avanza dentro de la parte y, al terminarla, la anota y pasa a la siguiente', () => {
    expect(siguiente(enCurso('mapa', 0), partes)).toEqual(enCurso('mapa', 1))
    expect(siguiente(enCurso('mapa', 5), partes)).toEqual(enCurso('productos', 0, ['mapa']))
  })

  it('después del último paso queda terminado', () => {
    const ultimo = enCurso('negocio', 1, ['mapa'])
    expect(esElUltimoPaso(ultimo, partes)).toBe(true)
    expect(siguiente(ultimo, partes)).toEqual({ v: 1, estado: 'terminado', parte: null, paso: 0, hechas: ['mapa', 'negocio'] })
  })

  it('retrocede dentro de la parte y, desde el primero, al último de la anterior', () => {
    expect(anterior(enCurso('vender', 3), partes)).toEqual(enCurso('vender', 2))
    expect(anterior(enCurso('vender', 0), partes)).toEqual(enCurso('productos', 3))
  })

  it('en el primero de todos, "Atrás" no se mueve', () => {
    expect(anterior(enCurso('mapa', 0), partes)).toEqual(enCurso('mapa', 0))
  })

  it('fuera de curso, avanzar y retroceder no hacen nada', () => {
    expect(siguiente(RECORRIDO_NUEVO, partes)).toEqual(RECORRIDO_NUEVO)
    expect(anterior({ ...RECORRIDO_NUEVO, estado: 'terminado' }, partes)).toEqual({ ...RECORRIDO_NUEVO, estado: 'terminado' })
  })

  it('si la parte donde iba ya no está, sigue en la primera que no vio', () => {
    // Iba en Tu equipo y ya no es administrador.
    const cajero = partesDe(CAJERO)
    expect(normalizar(enCurso('equipo', 1, ['mapa']), cajero)).toEqual(enCurso('vender', 0, ['mapa']))
  })

  it('un paso que ya no existe se corre al último que queda', () => {
    expect(normalizar(enCurso('caja', 9), partes)).toEqual(enCurso('caja', 3))
    expect(normalizar(RECORRIDO_NUEVO, partes)).toEqual(RECORRIDO_NUEVO)
  })

  it('el avance cuenta el paso que se está mirando', () => {
    const total = partes.reduce((s, p) => s + p.pasos.length, 0)
    expect(total).toBe(37)
    expect(avanceEnPorcentaje(enCurso('mapa', 0), partes)).toBe(Math.round((1 / 37) * 100))
    expect(avanceEnPorcentaje(enCurso('negocio', 1), partes)).toBe(100)
    expect(avanceEnPorcentaje({ ...RECORRIDO_NUEVO, estado: 'terminado' }, partes)).toBe(100)
    expect(avanceEnPorcentaje(RECORRIDO_NUEVO, partes)).toBe(0)
  })

  it('los minutos que quedan bajan al avanzar, y nunca llegan a cero antes de terminar', () => {
    expect(minutosQueQuedan(RECORRIDO_NUEVO, partes)).toBe(9)
    expect(minutosQueQuedan(enCurso('mapa', 0), partes)).toBe(9)
    // Desde la caja quedan 19 de los 37 pasos.
    expect(minutosQueQuedan(enCurso('caja', 0), partes)).toBe(5)
    expect(minutosQueQuedan(enCurso('negocio', 1), partes)).toBe(1)
    expect(minutosQueQuedan({ ...RECORRIDO_NUEVO, estado: 'terminado' }, partes)).toBe(0)
  })

  it('dice en qué parte y en qué paso va', () => {
    expect(etiquetaDelPaso(enCurso('vender', 1), partes)).toEqual({
      parte: 'Parte 3 de 10 · Vender y cobrar',
      paso: 'Paso 2 de 8',
    })
    expect(etiquetaDelPaso(RECORRIDO_NUEVO, partes)).toBeNull()
  })
})

describe('la bienvenida', () => {
  it('al dueño le promete lo que su recorrido enseña, con sus minutos', () => {
    expect(textoDeLaBienvenida(partesDe(DUENO), TERMINOS_POR_DEFECTO)).toBe(
      'Son 9 minutos, en partes cortas. Aprendes a vender, a cerrar la caja y a cargar tus productos, a tu ritmo y sin que nadie tenga que explicártelo.',
    )
  })

  it('al cajero no le promete cargar productos', () => {
    expect(textoDeLaBienvenida(partesDe(CAJERO), TERMINOS_POR_DEFECTO)).toBe(
      'Son 5 minutos, en partes cortas. Aprendes a vender y a cerrar la caja, a tu ritmo y sin que nadie tenga que explicártelo.',
    )
  })
})

describe('dónde va el globo', () => {
  const pantalla = { ancho: 1280, alto: 800 }
  const globo = { ancho: 380, alto: 220 }

  it('abajo de lo iluminado si cabe, centrado con él', () => {
    expect(lugarDelGlobo({ top: 100, left: 500, width: 200, height: 40 }, globo, pantalla)).toEqual({
      top: 152,
      left: 410,
      lado: 'abajo',
    })
  })

  it('arriba si abajo no cabe', () => {
    expect(lugarDelGlobo({ top: 600, left: 500, width: 200, height: 40 }, globo, pantalla)).toEqual({
      top: 368,
      left: 410,
      lado: 'arriba',
    })
  })

  it('a la derecha si no cabe ni abajo ni arriba', () => {
    // El cajón del menú entero: alto como la pantalla, angosto a la izquierda.
    expect(lugarDelGlobo({ top: 150, left: 10, width: 220, height: 500 }, globo, pantalla)).toEqual({
      top: 290,
      left: 242,
      lado: 'derecha',
    })
  })

  it('a la izquierda si a la derecha tampoco', () => {
    expect(lugarDelGlobo({ top: 150, left: 900, width: 370, height: 500 }, globo, pantalla)).toEqual({
      top: 290,
      left: 508,
      lado: 'izquierda',
    })
  })

  it('encima, sin salirse de la pantalla, si lo iluminado ocupa casi todo', () => {
    const lugar = lugarDelGlobo({ top: 20, left: 20, width: 1240, height: 760 }, globo, pantalla)
    expect(lugar.lado).toBe('encima')
    expect(lugar.top).toBe(800 - 12 - 220)
    expect(lugar.left).toBeGreaterThanOrEqual(12)
  })

  it('no se sale por los costados aunque lo iluminado esté pegado al borde', () => {
    expect(lugarDelGlobo({ top: 100, left: 1240, width: 30, height: 30 }, globo, pantalla).left).toBe(1280 - 12 - 380)
    expect(lugarDelGlobo({ top: 100, left: 0, width: 30, height: 30 }, globo, pantalla).left).toBe(12)
  })

  it('sin nada iluminado, al centro', () => {
    expect(lugarDelGlobo(null, globo, pantalla)).toEqual({ top: 290, left: 450, lado: 'centro' })
  })

  it('en una pantalla más chica que el globo, pegado al margen', () => {
    const lugar = lugarDelGlobo(null, globo, { ancho: 300, alto: 200 })
    expect(lugar).toEqual({ top: 12, left: 12, lado: 'centro' })
  })
})

describe('el agujero del velo', () => {
  const pantalla = { ancho: 1000, alto: 700 }

  it('rodea lo iluminado con un poco de aire', () => {
    expect(huecoDe([{ top: 100, left: 200, width: 50, height: 20 }], pantalla)).toEqual({
      top: 94,
      left: 194,
      width: 62,
      height: 32,
    })
  })

  it('junta varias piezas en un solo agujero', () => {
    const hueco = huecoDe(
      [
        { top: 600, left: 12, width: 200, height: 44 },
        { top: 646, left: 12, width: 200, height: 44 },
      ],
      pantalla,
    )
    expect(hueco).toEqual({ top: 594, left: 6, width: 212, height: 700 - 4 - 594 })
  })

  it('se recorta a la pantalla', () => {
    expect(huecoDe([{ top: -50, left: -50, width: 2000, height: 2000 }], pantalla)).toEqual({
      top: 4,
      left: 4,
      width: 992,
      height: 692,
    })
  })

  it('sin nada visible no hay agujero', () => {
    expect(huecoDe([], pantalla)).toBeNull()
    expect(huecoDe([{ top: 10, left: 10, width: 0, height: 0 }], pantalla)).toBeNull()
    expect(huecoDe([{ top: 900, left: 10, width: 100, height: 40 }], pantalla)).toBeNull()
    expect(huecoDe([{ top: 100, left: -400, width: 200, height: 40 }], pantalla)).toBeNull()
  })
})

describe('la hoja del teléfono', () => {
  it('va abajo si no tapa lo iluminado', () => {
    expect(ladoDeLaHoja(null, 260, 800)).toBe('abajo')
    expect(ladoDeLaHoja({ top: 100, left: 0, width: 300, height: 60 }, 260, 800)).toBe('abajo')
  })

  it('sube si abajo tapa lo iluminado y arriba cabe', () => {
    // La Ayuda, al pie del cajón del menú.
    expect(ladoDeLaHoja({ top: 700, left: 0, width: 224, height: 90 }, 260, 800)).toBe('arriba')
  })

  it('si no cabe en ningún lado, va donde queda más lugar', () => {
    expect(ladoDeLaHoja({ top: 200, left: 0, width: 300, height: 450 }, 260, 800)).toBe('arriba')
    expect(ladoDeLaHoja({ top: 100, left: 0, width: 300, height: 480 }, 260, 800)).toBe('abajo')
  })
})
