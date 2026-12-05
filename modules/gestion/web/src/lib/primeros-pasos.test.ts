import { describe, expect, it } from 'vitest'
import type { PreparacionFiscal } from '../api/preparacion-fiscal'
import {
  claveDeDescartados,
  cuantosSiSeSabe,
  descartar,
  leerDescartados,
  pasosPendientes,
  pasosQuePuedeHacer,
  type EstadoDelNegocio,
} from './primeros-pasos'

/** Un negocio recién dado de alta: vacío y sin nada configurado. */
const RECIEN_CREADO: EstadoDelNegocio = {
  productos: 0,
  ventas: 0,
  rutNegocio: null,
  rutConfirmado: false,
  emiteConSii: false,
}

const claves = (estado: EstadoDelNegocio, termino?: string) =>
  pasosPendientes(estado, termino).map((p) => p.clave)

describe('pasosPendientes', () => {
  // Auditoría 19-10: faltaban "agrega a quien atiende" y "abre la caja".
  it('con qué vender y la caja cerrada, antes de la primera venta pide abrir la caja', () => {
    expect(claves({ ...RECIEN_CREADO, productos: 12, cajaAbierta: false })).toEqual(['caja', 'venta', 'rut'])
    // Abierta, o sin saber, no se pide.
    expect(claves({ ...RECIEN_CREADO, productos: 12, cajaAbierta: true })).toEqual(['venta', 'rut'])
    expect(claves({ ...RECIEN_CREADO, productos: 12 })).toEqual(['venta', 'rut'])
    // Ya vendió: ya sabe.
    expect(claves({ ...RECIEN_CREADO, productos: 12, ventas: 4, cajaAbierta: false })).not.toContain('caja')
  })

  it('con el dueño solo, pide agregar a quien atiende, y se puede descartar', () => {
    const pasos = pasosPendientes({ ...RECIEN_CREADO, productos: 12, ventas: 4, personas: 1 })
    const personas = pasos.find((p) => p.clave === 'personas')
    expect(personas).toMatchObject({ titulo: 'Agrega a quien atiende', ruta: '/usuarios', descartable: true })
    expect(claves({ ...RECIEN_CREADO, productos: 12, ventas: 4, personas: 2 })).not.toContain('personas')
    expect(claves({ ...RECIEN_CREADO, productos: 12, ventas: 4, personas: 1, personasDescartado: true })).not.toContain('personas')
    expect(claves({ ...RECIEN_CREADO, productos: 12, ventas: 4, personas: null })).not.toContain('personas')
  })

  it('al que recién entra le pide lo primero: qué vender y su RUT', () => {
    expect(claves(RECIEN_CREADO)).toEqual(['productos', 'rut'])
  })

  it('la primera venta aparece RECIÉN cuando hay qué vender', () => {
    // Mandarlo al mostrador con el catálogo vacío es mandarlo a una pantalla
    // donde no puede hacer nada.
    expect(claves({ ...RECIEN_CREADO, productos: 12 })).toEqual(['venta', 'rut'])
  })

  it('SE APAGA SOLA cuando el negocio ya está andando', () => {
    expect(
      claves({ productos: 12, ventas: 3, rutNegocio: '76123456-0', rutConfirmado: false, emiteConSii: false }),
    ).toEqual([])
  })

  it('al que NO emite al SII no se le inventa una tarea del SII', () => {
    // Un almacén que da boleta de papel no tiene nada que comprobar, y ponerle
    // un pendiente que no le corresponde es ruido.
    expect(
      claves({ productos: 12, ventas: 3, rutNegocio: '76123456-0', rutConfirmado: false, emiteConSii: false }),
    ).not.toContain('sii')
  })

  it('al que SÍ emite y no comprobó el RUT, se lo recuerda', () => {
    expect(
      claves({ productos: 12, ventas: 3, rutNegocio: '76123456-0', rutConfirmado: false, emiteConSii: true }),
    ).toEqual(['sii'])
  })

  it('con el RUT ya confirmado, no queda nada', () => {
    expect(
      claves({ productos: 12, ventas: 3, rutNegocio: '76123456-0', rutConfirmado: true, emiteConSii: true }),
    ).toEqual([])
  })

  it('sin RUT no se pide comprobarlo: primero hay que cargarlo', () => {
    const pasos = claves({ ...RECIEN_CREADO, productos: 12, ventas: 3, emiteConSii: true })
    expect(pasos).toEqual(['rut'])
  })

  it('no pide el RUT al que ya lo tiene en sus datos del SII', () => {
    // Puso en marcha la emisión antes de llenar "Mi negocio": sus boletas ya
    // salen con ese RUT, y pedírselo otra vez es una tarea que no existe.
    expect(claves({ ...RECIEN_CREADO, productos: 12, ventas: 3, emiteConSii: true, rutEmisor: '76543210-3' })).toEqual([])
  })

  /**
   * UN CERO QUE NO SE SABE NO ES UN CERO. Al que entra al Resumen con Gastos
   * el catálogo le llegaba como lista vacía, y esto le pedía "Carga tus
   * productos" con el catálogo lleno.
   */
  it('sin saber cuántos productos hay, no pide cargarlos', () => {
    expect(claves({ ...RECIEN_CREADO, productos: null, ventas: null })).toEqual(['rut'])
  })

  /**
   * EL CASO DEL RESUMEN. Al que no puede preguntar por el catálogo se le
   * resuelve una lista vacía para no pedirla; esa lista no es un cero.
   */
  it('la lista vacía de quien no puede preguntar no es un cero', () => {
    const sinPermiso = cuantosSiSeSabe(false, [])
    expect(sinPermiso).toBeNull()
    expect(claves({ ...RECIEN_CREADO, productos: sinPermiso, ventas: cuantosSiSeSabe(false, []) })).not.toContain(
      'productos',
    )
  })

  it('mientras no contesta tampoco es un cero, y cuando contesta cuenta lo que llegó', () => {
    expect(cuantosSiSeSabe(true, undefined)).toBeNull()
    expect(cuantosSiSeSabe(true, [])).toBe(0)
    expect(cuantosSiSeSabe(true, [{}, {}])).toBe(2)
  })

  it('sin saber cuántas ventas hay, no pide la primera venta', () => {
    expect(claves({ ...RECIEN_CREADO, productos: 12, ventas: null })).toEqual(['rut'])
  })

  it('habla en el vocabulario del negocio', () => {
    // Una verdulería no carga "productos": carga lo que tenga configurado.
    const [primero] = pasosPendientes(RECIEN_CREADO, 'artículos')
    expect(primero.titulo).toBe('Carga tus artículos')
  })
})

describe('el paso de la emisión', () => {
  /** Un negocio andando: con productos, ventas y RUT confirmado. */
  const ANDANDO: EstadoDelNegocio = {
    productos: 40,
    ventas: 300,
    rutNegocio: '76123456-0',
    rutConfirmado: true,
    emiteConSii: false,
  }
  const SIN_NADA: PreparacionFiscal = {
    emisorCompleto: false,
    certificado: 'falta',
    folios: {},
    listoParaEmitir: false,
    faltantes: ['emisor', 'certificado', 'folios'],
  }
  const LISTO: PreparacionFiscal = {
    emisorCompleto: true,
    certificado: 'vigente',
    folios: { '39': 200 },
    listoParaEmitir: true,
    faltantes: [],
  }
  const paso = (estado: EstadoDelNegocio) => pasosPendientes(estado).find((p) => p.clave === 'emision')

  it('sin saber qué contestó el servidor no inventa el paso', () => {
    expect(paso({ ...ANDANDO, preparacionFiscal: null })).toBeUndefined()
    expect(paso(ANDANDO)).toBeUndefined()
  })

  it('al que no emite le PREGUNTA si va a emitir, y lleva a la pestaña SII', () => {
    const emision = paso({ ...ANDANDO, preparacionFiscal: SIN_NADA })
    expect(emision).toMatchObject({
      titulo: '¿Vas a dar boleta o factura electrónica?',
      accion: 'Prepara la emisión',
      ruta: '/configuracion?paso=emisor#sii',
      descartable: true,
    })
  })

  it('nombra el certificado y los folios, que antes no aparecían en ninguna parte', () => {
    expect(paso({ ...ANDANDO, preparacionFiscal: SIN_NADA })?.detalle).toMatch(/certificado digital.*folios/)
  })

  it('descartado no vuelve', () => {
    expect(paso({ ...ANDANDO, preparacionFiscal: SIN_NADA, emisionDescartada: true })).toBeUndefined()
  })

  it('con la emisión ENCENDIDA y algo pendiente no es una pregunta: no se descarta', () => {
    // Sus ventas están saliendo sin documento. Aunque hace un mes haya dicho
    // "no emito", ahora la encendió y le falta algo.
    const emision = paso({
      ...ANDANDO,
      emiteConSii: true,
      emisionDescartada: true,
      preparacionFiscal: { ...LISTO, listoParaEmitir: false, faltantes: ['folios'] },
    })
    expect(emision).toMatchObject({
      titulo: 'Te falta cargar folios para emitir',
      ruta: '/configuracion?paso=folios#sii',
    })
    expect(emision?.descartable).toBeFalsy()
  })

  // 24-10-2026: lo que contestó al registrarse.
  it('el que dijo al registrarse que emite tiene la emisión pendiente, y no la puede descartar', () => {
    const emision = paso({ ...ANDANDO, preparacionFiscal: SIN_NADA, dijoQueEmite: true, emisionDescartada: true })
    expect(emision?.descartable).toBeFalsy()
    expect(emision?.titulo).toMatch(/^Te falta .* para emitir$/)
    expect(emision?.detalle).toContain('Al registrarte dijiste')
    const lista = paso({ ...ANDANDO, preparacionFiscal: LISTO, dijoQueEmite: true })
    expect(lista?.accion).toBe('Encender la emisión')
    expect(lista?.descartable).toBeFalsy()
  })

  it('al que dijo al registrarse que no emite, no se le vuelve a preguntar', () => {
    expect(paso({ ...ANDANDO, preparacionFiscal: SIN_NADA, dijoQueEmite: false })).toBeUndefined()
  })

  it('con la emisión encendida y todo listo no hay nada que hacer', () => {
    expect(paso({ ...ANDANDO, emiteConSii: true, preparacionFiscal: LISTO })).toBeUndefined()
  })

  it('con todo listo pero apagada, ofrece encenderla', () => {
    expect(paso({ ...ANDANDO, preparacionFiscal: LISTO })).toMatchObject({
      accion: 'Encender la emisión',
      ruta: '/configuracion?paso=encender#sii',
    })
  })

  it('va después de lo obligatorio: primero qué vender', () => {
    const claves = pasosPendientes({ ...RECIEN_CREADO, preparacionFiscal: SIN_NADA }).map((p) => p.clave)
    expect(claves).toEqual(['productos', 'emision'])
  })

  /**
   * LOS DATOS FISCALES UNA SOLA VEZ. El Resumen pedía el RUT, después los datos
   * fiscales para emitir y después comprobar el RUT: tres renglones para lo
   * mismo. Cuando la emisión lleva a "Datos fiscales", el RUT va ahí adentro.
   */
  it('con la emisión pidiendo los datos fiscales no pide además el RUT', () => {
    const claves = pasosPendientes({ ...RECIEN_CREADO, preparacionFiscal: SIN_NADA }).map((p) => p.clave)
    expect(claves).not.toContain('rut')
  })

  it('ni comprobarlo, aunque tenga la emisión encendida', () => {
    const claves = pasosPendientes({
      ...ANDANDO,
      rutConfirmado: false,
      emiteConSii: true,
      preparacionFiscal: SIN_NADA,
    }).map((p) => p.clave)
    expect(claves).toEqual(['emision'])
  })

  it('si contesta "No emito", el RUT vuelve: igual va en el ticket', () => {
    const claves = pasosPendientes({
      ...RECIEN_CREADO,
      preparacionFiscal: SIN_NADA,
      emisionDescartada: true,
    }).map((p) => p.clave)
    expect(claves).toEqual(['productos', 'rut'])
  })

  it('con los datos fiscales listos y faltando los folios, el RUT sin comprobar se sigue pidiendo', () => {
    const claves = pasosPendientes({
      ...ANDANDO,
      rutConfirmado: false,
      emiteConSii: true,
      preparacionFiscal: { ...LISTO, listoParaEmitir: false, faltantes: ['folios'] },
    }).map((p) => p.clave)
    expect(claves).toEqual(['emision', 'sii'])
  })
})

describe('los pasos que la persona puede hacer', () => {
  /**
   * Cada paso lleva a una pantalla. Al cajero le aparecía "Carga el RUT de tu
   * negocio" con el botón a Configuración, que es del dueño: una puerta que le
   * contesta "no tienes acceso".
   */
  it('se queda solo con los que llevan a una pantalla donde puede entrar', () => {
    const pasos = pasosPendientes({ ...RECIEN_CREADO, productos: 12 })
    const soloElMostrador = pasosQuePuedeHacer(pasos, (ruta) => ruta === '/pos')
    expect(soloElMostrador.map((p) => p.clave)).toEqual(['venta'])
  })

  it('pregunta por la pantalla, sin la consulta ni el ancla del enlace', () => {
    const preguntadas: string[] = []
    const pasos = pasosPendientes({ ...RECIEN_CREADO, productos: 12, rutNegocio: '76123456-0', preparacionFiscal: null })
    pasosQuePuedeHacer(
      [...pasos, { clave: 'emision', titulo: '', detalle: '', ruta: '/configuracion?paso=folios#sii', accion: '' }],
      (ruta) => {
        preguntadas.push(ruta)
        return true
      },
    )
    expect(preguntadas).toContain('/configuracion')
    expect(preguntadas.some((r) => r.includes('?') || r.includes('#'))).toBe(false)
  })
})

describe('los pasos descartados', () => {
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

  it('se acuerdan por negocio', () => {
    const a = almacen()
    descartar(a, 'negocio-1', 'emision')
    expect(leerDescartados(a, 'negocio-1')).toEqual(['emision'])
    expect(leerDescartados(a, 'negocio-2')).toEqual([])
  })

  it('descartar dos veces no repite', () => {
    const a = almacen()
    descartar(a, 'n', 'emision')
    expect(descartar(a, 'n', 'emision')).toEqual(['emision'])
  })

  it('sin almacenamiento no rompe: lee vacío y descartar igual devuelve la lista', () => {
    const roto = almacen({}, true)
    expect(leerDescartados(roto, 'n')).toEqual([])
    expect(descartar(roto, 'n', 'emision')).toEqual(['emision'])
    expect(leerDescartados(null, 'n')).toEqual([])
  })

  it('un valor que no es JSON cuenta como nada descartado', () => {
    expect(leerDescartados(almacen({ [claveDeDescartados('n')]: 'no es json' }), 'n')).toEqual([])
  })
})
