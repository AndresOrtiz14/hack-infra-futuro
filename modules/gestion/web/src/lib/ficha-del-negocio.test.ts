import { describe, expect, it } from 'vitest'
import {
  ajusteDelEmisor,
  direccionEnUnaLinea,
  fichaDelNegocio,
  loQueFalta,
  partirDireccion,
  rutQueEmite,
  type FichaDelNegocio,
  type NegocioGuardado,
} from './ficha-del-negocio'
import type { Emisor } from '../api/emisor'

const EMISOR: Emisor = {
  rut: '76543210-3',
  razonSocial: 'COMERCIAL LA ESQUINA SPA',
  giro: 'VENTA AL POR MENOR EN ALMACENES NO ESPECIALIZADOS',
  actividadEconomica: [471100],
  direccionOrigen: 'LOS AROMOS 450',
  comunaOrigen: 'TOME',
  fechaResolucion: '2026-08-15',
  numeroResolucion: 80,
}

const NEGOCIO: NegocioGuardado = {
  rutNegocio: '76543210-3',
  razonSocial: 'La Esquina',
  giroNegocio: 'Almacén',
  direccionNegocio: 'Los Aromos 450, Tomé',
}

const FICHA: FichaDelNegocio = {
  rut: '76543210-3',
  razonSocial: 'COMERCIAL LA ESQUINA SPA',
  giro: 'VENTA AL POR MENOR EN ALMACENES NO ESPECIALIZADOS',
  direccion: 'LOS AROMOS 450',
  comuna: 'TOME',
}

describe('cuál de los dos datos manda', () => {
  it('manda el que sale impreso: la razón social y el giro de los datos fiscales', () => {
    // El caso real: el negocio tiene "La Esquina" (10 caracteres) y la boleta
    // sale con la razón social larga. Corregir la corta no cambiaba el papel.
    expect(fichaDelNegocio(NEGOCIO, EMISOR)).toEqual({
      rut: '76543210-3',
      razonSocial: 'COMERCIAL LA ESQUINA SPA',
      giro: 'VENTA AL POR MENOR EN ALMACENES NO ESPECIALIZADOS',
      direccion: 'LOS AROMOS 450',
      comuna: 'TOME',
    })
  })

  it('el RUT que se muestra sale de la ficha del negocio: es el ancla de la verificación', () => {
    const ficha = fichaDelNegocio(
      { ...NEGOCIO, rutNegocio: '11111111-1' },
      { ...EMISOR, rut: '76543210-3' },
    )
    expect(ficha.rut).toBe('11111111-1')
  })

  it('sin datos fiscales todavía, vale lo que escribió el comerciante', () => {
    expect(fichaDelNegocio(NEGOCIO, null)).toEqual({
      rut: '76543210-3',
      razonSocial: 'La Esquina',
      giro: 'Almacén',
      direccion: 'Los Aromos 450',
      comuna: 'Tomé',
    })
  })

  it('la dirección vieja de una línea se abre en dos campos a la vista', () => {
    // Lo guardado siempre fue una línea libre. Se muestra partido para que el
    // comerciante lo revise, no se manda partido a ciegas.
    const ficha = fichaDelNegocio({ ...NEGOCIO, direccionNegocio: 'Los Aromos 450' }, null)
    expect(ficha.direccion).toBe('Los Aromos 450')
    expect(ficha.comuna).toBe('')
  })

  it('un dato fiscal en blanco no pisa al del negocio', () => {
    const ficha = fichaDelNegocio(NEGOCIO, {
      ...EMISOR,
      giro: '',
      direccionOrigen: '',
      comunaOrigen: '',
    })
    expect(ficha.giro).toBe('Almacén')
    expect(ficha.direccion).toBe('Los Aromos 450')
    expect(ficha.comuna).toBe('Tomé')
  })

  it('sin RUT en el negocio, lo completa el de los datos fiscales', () => {
    expect(fichaDelNegocio({ ...NEGOCIO, rutNegocio: null }, EMISOR).rut).toBe('76543210-3')
  })

  it('sin nada cargado en ninguno de los dos lados, queda vacío y no inventa', () => {
    expect(fichaDelNegocio(null, null)).toEqual({
      rut: '',
      razonSocial: '',
      giro: '',
      direccion: '',
      comuna: '',
    })
  })
})

describe('el RUT con el que se emite', () => {
  it('manda el de los datos fiscales, aunque la ficha diga otro', () => {
    // Es el RUTEmisor de cada boleta y el nombre al que están hechos los folios
    // del SII. Cambiarlo solos rompe el CAF cargado.
    expect(rutQueEmite(EMISOR, { ...FICHA, rut: '11111111-1' })).toBe('76543210-3')
  })

  it('cuando todavía no hay datos fiscales, lo completa el de la ficha', () => {
    expect(rutQueEmite(null, FICHA)).toBe('76543210-3')
  })

  it('unos datos fiscales sin RUT tampoco se quedan sin uno', () => {
    expect(rutQueEmite({ ...EMISOR, rut: '  ' }, FICHA)).toBe('76543210-3')
  })
})

describe('la dirección de una línea vuelve a calle y comuna', () => {
  it('corta en la última coma', () => {
    expect(partirDireccion('Los Aromos 450, Depto 2, Tomé')).toEqual({
      calle: 'Los Aromos 450, Depto 2',
      comuna: 'Tomé',
    })
  })

  it('sin coma no inventa comuna: queda vacía y se pide', () => {
    expect(partirDireccion('Los Aromos 450')).toEqual({
      calle: 'Los Aromos 450',
      comuna: '',
    })
  })

  it('una coma al final no deja media comuna', () => {
    expect(partirDireccion('Los Aromos 450,')).toEqual({
      calle: 'Los Aromos 450,',
      comuna: '',
    })
  })

  it('las dos vuelven a una sola línea, como se lee en el ticket', () => {
    expect(direccionEnUnaLinea('Los Aromos 450', 'Tomé')).toBe('Los Aromos 450, Tomé')
  })

  it('sin comuna, la línea no queda con una coma colgando', () => {
    expect(direccionEnUnaLinea('Los Aromos 450', '  ')).toBe('Los Aromos 450')
  })
})

describe('qué hacer con los datos fiscales al guardar la ficha', () => {
  it('lo que se corrige en la ficha viaja a los datos fiscales, que son los que se imprimen', () => {
    const ajuste = ajusteDelEmisor(EMISOR, {
      ...FICHA,
      giro: 'VENTA AL POR MENOR EN ALMACENES',
      direccion: 'Los Aromos 450',
      comuna: 'Tomé',
    })
    expect(ajuste).toEqual({
      estado: 'actualizar',
      emisor: {
        ...EMISOR,
        giro: 'VENTA AL POR MENOR EN ALMACENES',
        direccionOrigen: 'Los Aromos 450',
        comunaOrigen: 'Tomé',
      },
    })
  })

  it('EL RUT CON EL QUE SE EMITE NO SE TOCA, aunque la ficha traiga otro', () => {
    // Lo que se emitió con un RUT no se puede reescribir con otro por guardar
    // un teléfono: el CAF cargado deja de corresponder y el SII rechaza el
    // sobre entero semanas después.
    const ajuste = ajusteDelEmisor(EMISOR, { ...FICHA, rut: '11111111-1', giro: 'ALMACEN' })
    expect(ajuste.estado).toBe('actualizar')
    if (ajuste.estado !== 'actualizar') return
    expect(ajuste.emisor.rut).toBe('76543210-3')
  })

  it('si lo único distinto es el RUT, no hay nada que guardar', () => {
    expect(ajusteDelEmisor(EMISOR, { ...FICHA, rut: '11111111-1' })).toEqual({ estado: 'al_dia' })
  })

  it('la comuna es la del campo de la comuna, no lo que venga después de una coma', () => {
    // El comerciante agrega el número de local al final de la dirección. Antes
    // eso pasaba a ser la comuna que sale en el XML del SII, sin avisar.
    const ajuste = ajusteDelEmisor(EMISOR, {
      ...FICHA,
      direccion: 'LOS AROMOS 450, Local 2',
      comuna: 'TOME',
    })
    expect(ajuste).toEqual({
      estado: 'actualizar',
      emisor: { ...EMISOR, direccionOrigen: 'LOS AROMOS 450, Local 2', comunaOrigen: 'TOME' },
    })
  })

  it('el código de actividad y la resolución no se tocan: no están en la ficha', () => {
    const ajuste = ajusteDelEmisor(EMISOR, { ...FICHA, razonSocial: 'OTRO NOMBRE SPA' })
    expect(ajuste.estado).toBe('actualizar')
    if (ajuste.estado !== 'actualizar') return
    expect(ajuste.emisor.actividadEconomica).toEqual([471100])
    expect(ajuste.emisor.fechaResolucion).toBe('2026-08-15')
    expect(ajuste.emisor.numeroResolucion).toBe(80)
  })

  it('si ya dicen lo mismo, no se hace el viaje', () => {
    expect(ajusteDelEmisor(EMISOR, FICHA)).toEqual({ estado: 'al_dia' })
  })

  it('sin datos fiscales cargados no se crean acá: falta el código de actividad y la resolución', () => {
    expect(ajusteDelEmisor(null, FICHA)).toEqual({ estado: 'sin_emisor' })
  })

  it('si no se pudieron leer los datos fiscales, se dice, no se hace como si no hubiera', () => {
    // Un corte de red o un 403 devuelven lo mismo que un negocio sin datos
    // fiscales: nada. Tratarlos igual deja la boleta saliendo con el nombre
    // viejo y la pantalla diciendo que quedó arreglado.
    expect(ajusteDelEmisor(null, FICHA, false)).toEqual({ estado: 'no_se_pudo_revisar' })
    expect(ajusteDelEmisor(EMISOR, { ...FICHA, giro: 'OTRO' }, false)).toEqual({
      estado: 'no_se_pudo_revisar',
    })
  })

  it('no se manda algo que el SII va a rechazar entero: dice qué falta', () => {
    expect(
      ajusteDelEmisor(EMISOR, { ...FICHA, razonSocial: '', giro: '   ' }),
    ).toEqual({ estado: 'faltan_datos', falta: ['la razón social', 'el giro'] })
  })

  it('con la comuna en blanco no se manda: el SII la exige', () => {
    expect(ajusteDelEmisor(EMISOR, { ...FICHA, comuna: '' })).toEqual({
      estado: 'faltan_datos',
      falta: ['la comuna'],
    })
  })

  it('el RUT en blanco en la ficha no frena la corrección de lo impreso', () => {
    // No se escribe el RUT desde acá, así que no hay por qué exigirlo para
    // corregir la razón social.
    const ajuste = ajusteDelEmisor(EMISOR, { ...FICHA, rut: '', giro: 'ALMACEN' })
    expect(ajuste.estado).toBe('actualizar')
  })
})

describe('qué le falta a la ficha antes de mandarla', () => {
  it('con todo cargado no falta nada', () => {
    expect(loQueFalta(FICHA)).toEqual([])
  })

  it('la comuna falta cuando su campo está vacío', () => {
    expect(loQueFalta({ ...FICHA, comuna: '' })).toEqual(['la comuna'])
  })

  it('un negocio recién dado de alta ve los cinco por su nombre', () => {
    expect(loQueFalta({ rut: '', razonSocial: '', giro: '', direccion: '', comuna: '' })).toEqual([
      'el RUT',
      'la razón social',
      'el giro',
      'la dirección',
      'la comuna',
    ])
  })
})
