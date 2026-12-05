import { describe, expect, it } from 'vitest'
import type { CategoriaConModulos, ModuloDelNegocio } from '../api/modulos'
import type { PreparacionFiscal } from '../api/preparacion-fiscal'
import {
  enlaceAlPaso,
  enUnaFrase,
  estadoDeUnPaso,
  listaParaEncender,
  loQueFaltaParaEmitir,
  modulosAlEncenderLaEmision,
  pasoCumplido,
  pasoDeLaDireccion,
  pasoQueToca,
  pasosQueFaltan,
  resumenDeLaEmision,
} from './preparacion-fiscal'

/** Un negocio recién creado: no tiene nada de lo que hace falta para emitir. */
const SIN_NADA: PreparacionFiscal = {
  emisorCompleto: false,
  certificado: 'falta',
  folios: {},
  listoParaEmitir: false,
  faltantes: ['emisor', 'certificado', 'folios'],
}

/** Con todo: datos, certificado vigente y folios de boleta. */
const LISTO: PreparacionFiscal = {
  emisorCompleto: true,
  certificado: 'vigente',
  folios: { '39': 120 },
  listoParaEmitir: true,
  faltantes: [],
}

describe('loQueFaltaParaEmitir', () => {
  it('va en el orden del trámite aunque el servidor lo mande desordenado', () => {
    // Los folios se piden CON el certificado: nombrarlos primero es mandar al
    // comerciante a un paso que todavía no puede hacer.
    const faltan = loQueFaltaParaEmitir({ ...SIN_NADA, faltantes: ['folios', 'certificado', 'emisor'] })
    expect(faltan.map((f) => f.paso)).toEqual(['emisor', 'certificado', 'folios'])
  })

  it('con todo listo no falta nada', () => {
    expect(loQueFaltaParaEmitir(LISTO)).toEqual([])
    expect(listaParaEncender(LISTO)).toBe(true)
  })

  it('al certificado vencido le pide renovarlo, no subirlo', () => {
    const [certificado] = loQueFaltaParaEmitir({
      ...LISTO,
      certificado: 'vencido',
      listoParaEmitir: false,
      faltantes: ['certificado'],
    })
    expect(certificado.queHacer).toBe('renovar tu certificado digital')
  })

  it('LA RESOLUCIÓN EN 0 emitiendo de verdad: dice eso, no "completa tus datos"', () => {
    const [emisor] = loQueFaltaParaEmitir({
      ...LISTO,
      emisorCompleto: false,
      listoParaEmitir: false,
      faltantes: ['emisor'],
      resolucionDePrueba: true,
    })
    expect(emisor.queHacer).toBe('poner el número y la fecha de tu resolución del SII')
    expect(emisor.porQue).toContain('Quedó en 0')
    const conCero = { ...LISTO, listoParaEmitir: false, faltantes: ['emisor'], resolucionDePrueba: true }
    expect(resumenDeLaEmision(conCero, true)?.texto).toBe(
      'Boletas y facturas electrónicas: te falta poner el número y la fecha de tu resolución del SII',
    )
  })

  it('ignora lo que no conoce: una clave interna no se le muestra a nadie', () => {
    const faltan = loQueFaltaParaEmitir({ ...LISTO, listoParaEmitir: false, faltantes: ['folios', 'algo_nuevo'] })
    expect(faltan.map((f) => f.paso)).toEqual(['folios'])
  })

  it('si el servidor dice que no está listo pero no dice qué falta, lo saca de los datos', () => {
    // Nunca se afirma "al día" porque la lista vino vacía.
    const faltan = loQueFaltaParaEmitir({
      emisorCompleto: true,
      certificado: 'vigente',
      folios: { '39': 0 },
      listoParaEmitir: false,
      faltantes: [],
    })
    expect(faltan.map((f) => f.paso)).toEqual(['folios'])
  })

  it('dice cada paso cumplido o pendiente', () => {
    const soloFolios = { ...LISTO, listoParaEmitir: false, faltantes: ['folios'] }
    expect(pasoCumplido(soloFolios, 'certificado')).toBe(true)
    expect(pasoCumplido(soloFolios, 'folios')).toBe(false)
  })
})

describe('resumenDeLaEmision', () => {
  it('"Facturación al día con el SII" SOLO con todo listo y la emisión encendida', () => {
    expect(resumenDeLaEmision(LISTO, true)).toEqual({
      texto: 'Facturación al día con el SII',
      tono: 'ok',
      paso: null,
    })
  })

  it('con todo cargado pero ventas sin boleta o boletas trabadas, NO está al día', () => {
    // Tener los tres pasos hechos no es lo mismo que estar al día: las boletas
    // trabadas solo quedaban en el log del servidor.
    expect(resumenDeLaEmision(LISTO, true, { trabadas: 0, sinBoleta: 2, paraEmitir: 2 })).toEqual({
      texto: '2 ventas quedaron sin boleta',
      tono: 'alerta',
      paso: null,
    })
    expect(resumenDeLaEmision(LISTO, true, { trabadas: 1, sinBoleta: 0, paraEmitir: 0 })?.texto).toBe(
      '1 boleta no ha llegado al SII',
    )
    expect(resumenDeLaEmision(LISTO, true, { trabadas: 0, sinBoleta: 0, paraEmitir: 0 })?.texto).toBe(
      'Facturación al día con el SII',
    )
  })

  it('encendida pero sin folios NO está al día: dice lo primero que falta, en ámbar', () => {
    // Es el caso que motivó todo esto: el módulo encendido y cada venta
    // fallando al emitir, con el Resumen diciendo que estaba al día.
    const resumen = resumenDeLaEmision({ ...LISTO, listoParaEmitir: false, faltantes: ['folios'] }, true)
    expect(resumen).toEqual({ texto: 'Boletas y facturas electrónicas: te falta cargar folios', tono: 'alerta', paso: 'folios' })
  })

  it('con todo pendiente nombra solo lo primero, que es lo único que se puede hacer ahora', () => {
    expect(resumenDeLaEmision(SIN_NADA, false)?.texto).toBe(
      'Boletas y facturas electrónicas: te falta completar tus datos fiscales',
    )
  })

  it('con la emisión apagada lo pendiente no es alarma: tono neutro', () => {
    expect(resumenDeLaEmision(SIN_NADA, false)?.tono).toBe('neutro')
  })

  it('con todo listo pero apagada, lo que falta es encenderla', () => {
    expect(resumenDeLaEmision(LISTO, false)).toEqual({
      texto: 'Boletas y facturas electrónicas: te falta encenderlas',
      tono: 'neutro',
      paso: 'encender',
    })
  })

  it('si el servidor se contradice (listo, pero con faltantes) no se dice "al día"', () => {
    const resumen = resumenDeLaEmision({ ...LISTO, faltantes: ['certificado'] }, true)
    expect(resumen?.texto).toBe('Boletas y facturas electrónicas: te falta subir tu certificado digital')
  })

  it('sin respuesta del servidor no afirma nada', () => {
    expect(resumenDeLaEmision(null, true)).toBeNull()
    expect(resumenDeLaEmision(undefined, false)).toBeNull()
  })
})

describe('enUnaFrase', () => {
  it('une la lista como se dice', () => {
    expect(enUnaFrase(loQueFaltaParaEmitir(SIN_NADA))).toBe('datos fiscales, certificado digital y folios')
    expect(enUnaFrase(loQueFaltaParaEmitir({ ...SIN_NADA, faltantes: ['folios'] }))).toBe('folios')
  })
})

describe('pasosQueFaltan', () => {
  it('dice los números como se dicen', () => {
    expect(pasosQueFaltan([1, 2, 3])).toBe('faltan los pasos 1 a 3')
    expect(pasosQueFaltan([3, 1])).toBe('faltan los pasos 1 y 3')
    expect(pasosQueFaltan([2, 3])).toBe('faltan los pasos 2 y 3')
    expect(pasosQueFaltan([2])).toBe('falta el paso 2')
    expect(pasosQueFaltan([])).toBe('')
  })
})

describe('estadoDeUnPaso', () => {
  it('ENCENDIDA SIN LO NECESARIO NO LLEVA VISTO: dice que no emite y qué falta, en ámbar', () => {
    expect(estadoDeUnPaso(SIN_NADA, true, 'encender')).toEqual({
      texto: 'Encendida, pero todavía no emite: faltan los pasos 1 a 3',
      tono: 'alerta',
      hecho: false,
    })
    expect(estadoDeUnPaso({ ...SIN_NADA, faltantes: ['folios'] }, true, 'encender')?.texto).toBe(
      'Encendida, pero todavía no emite: falta el paso 3',
    )
  })

  it('encendida y con todo, recién ahí va el visto', () => {
    expect(estadoDeUnPaso(LISTO, true, 'encender')).toEqual({ texto: 'Encendida', tono: 'ok', hecho: true })
  })

  it('sin respuesta del servidor no pone visto en nada', () => {
    expect(estadoDeUnPaso(null, true, 'encender')?.hecho).toBe(false)
    expect(estadoDeUnPaso(null, false, 'emisor')).toBeNull()
  })

  it('apagada es un pendiente más, sin alarma', () => {
    expect(estadoDeUnPaso(SIN_NADA, false, 'encender')).toEqual({ texto: 'Pendiente', tono: 'neutro', hecho: false })
    expect(estadoDeUnPaso(SIN_NADA, false, 'certificado')?.texto).toBe('Pendiente')
    expect(estadoDeUnPaso(LISTO, false, 'folios')).toEqual({ texto: 'Listo', tono: 'ok', hecho: true })
  })
})

describe('pasoQueToca', () => {
  it('es el primero pendiente, en el orden del trámite', () => {
    expect(pasoQueToca(SIN_NADA, false)).toBe('emisor')
    expect(pasoQueToca({ ...SIN_NADA, faltantes: ['folios', 'certificado'] }, true)).toBe('certificado')
  })

  it('con todo listo toca encenderla, y encendida no toca nada', () => {
    expect(pasoQueToca(LISTO, false)).toBe('encender')
    expect(pasoQueToca(LISTO, true)).toBeNull()
  })
})

describe('el enlace a cada paso', () => {
  it('abre la pestaña SII parada en ese paso', () => {
    expect(enlaceAlPaso('certificado')).toBe('/configuracion?paso=certificado#sii')
  })

  it('lee el paso de la dirección y descarta lo que no es un paso', () => {
    expect(pasoDeLaDireccion('?paso=folios')).toBe('folios')
    expect(pasoDeLaDireccion('?paso=encender')).toBe('encender')
    expect(pasoDeLaDireccion('?paso=cualquiercosa')).toBeNull()
    expect(pasoDeLaDireccion('')).toBeNull()
  })
})

describe('modulosAlEncenderLaEmision', () => {
  const modulo = (clave: string, activo: boolean, requiere: string[] = []): ModuloDelNegocio => ({
    clave,
    nombre: clave,
    descripcion: '',
    activo,
    disponible: true,
    planQueLoTrae: null,
    apagable: true,
    requiere,
  })

  it('suma fiscal y lo que necesita, sin apagar nada de lo que ya estaba', () => {
    // El PUT recibe el estado FINAL: mandar solo "fiscal" apagaría el resto.
    const categorias: CategoriaConModulos[] = [
      {
        categoria: 'nucleo',
        nombre: 'Para cualquier negocio',
        modulos: [
          modulo('dashboard', true),
          modulo('ventas', false),
          modulo('clientes', true),
          modulo('fiscal', false, ['ventas']),
        ],
      },
      { categoria: 'botilleria', nombre: 'Botillería', modulos: [modulo('clientes', true)] },
    ]
    expect(modulosAlEncenderLaEmision(categorias).sort()).toEqual(['clientes', 'dashboard', 'fiscal', 'ventas'])
  })
})
