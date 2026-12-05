import { describe, expect, it } from 'vitest'
import type { DatosTicket } from '../../components/Ticket'
import { piezasDelPapel } from '../../lib/papel-tributario'
import {
  avisoDeFoliosPropios,
  bloqueVigente,
  conElFolioUsado,
  diaEnChile,
  foliosLibres,
  hayQueApartar,
  juntarConElServidor,
  lineaDeLosFolios,
  llevaFolioPropio,
  noDisponibles,
  papelDeLaBoletaSinInternet,
  siguienteFolio,
  type BloqueDeLaCaja,
} from './folios-propios'

/*
 * LOS FOLIOS PROPIOS DE LA CAJA (30-10-2026): la boleta de verdad sin
 * internet. Un folio nunca sale dos veces, un bloque vencido no se usa, y sin
 * folios sale el comprobante provisorio.
 */

const DONDE = { negocio: 'almacen', dispositivoId: '7f3a2b1c-0000-4000-8000-000000000001' }
// 14:00 en Chile del 30 de octubre.
const HOY = new Date('2026-10-30T17:00:00.000Z')

function bloque(desde: number, hasta: number, cambios: Partial<BloqueDeLaCaja> = {}): BloqueDeLaCaja {
  return {
    clave: `almacen|${DONDE.dispositivoId}|39|${desde}`,
    negocio: DONDE.negocio,
    dispositivoId: DONDE.dispositivoId,
    tipoDte: 39,
    cafId: 'caf-1',
    desde,
    hasta,
    venceEl: '2027-04-30',
    usados: [],
    ...cambios,
  }
}

describe('el siguiente folio', () => {
  it('es el más bajo que no salió', () => {
    expect(siguienteFolio([bloque(1201, 1230)], HOY)?.folio).toBe(1201)
    expect(siguienteFolio([bloque(1201, 1230, { usados: [1201, 1202] })], HOY)?.folio).toBe(1203)
    // Lo que manda es lo anotado, no el orden: el libre más bajo, aunque haya uno usado después.
    expect(siguienteFolio([bloque(1201, 1230, { usados: [1201, 1203] })], HOY)?.folio).toBe(1202)
  })

  it('no repite: tomar uno y volver a elegir da el que sigue, hasta acabarse', () => {
    let b = bloque(10, 12)
    const salieron: number[] = []
    for (;;) {
      const s = siguienteFolio([b], HOY)
      if (s === null) break
      salieron.push(s.folio)
      b = conElFolioUsado(s.bloque, s.folio)
    }
    expect(salieron).toEqual([10, 11, 12])
    expect(new Set(salieron).size).toBe(salieron.length)
    expect(foliosLibres([b], HOY)).toBe(0)
  })

  it('usa primero el bloque que vence antes', () => {
    const tarde = bloque(500, 529, { venceEl: '2027-06-01' })
    const pronto = bloque(900, 929, { venceEl: '2026-12-01' })
    expect(siguienteFolio([tarde, pronto], HOY)?.folio).toBe(900)
  })

  it('sin folios libres no hay siguiente: la venta sale con el comprobante provisorio', () => {
    expect(siguienteFolio([], HOY)).toBeNull()
    expect(siguienteFolio([bloque(1, 2, { usados: [1, 2] })], HOY)).toBeNull()
  })
})

describe('el bloque vencido', () => {
  it('vence el día chileno que dice el servidor, no antes', () => {
    expect(diaEnChile(HOY)).toBe('2026-10-30')
    // 23:30 del 30 en Chile ya es 31 en UTC: sigue siendo el 30.
    expect(diaEnChile(new Date('2026-10-31T02:30:00.000Z'))).toBe('2026-10-30')
    expect(bloqueVigente({ venceEl: '2026-10-31' }, HOY)).toBe(true)
    expect(bloqueVigente({ venceEl: '2026-10-30' }, HOY)).toBe(false)
    expect(bloqueVigente({ venceEl: null }, HOY)).toBe(true)
  })

  it('no se usa ni se cuenta', () => {
    const vencido = bloque(100, 129, { venceEl: '2026-10-30' })
    const vigente = bloque(200, 201)
    expect(siguienteFolio([vencido, vigente], HOY)?.folio).toBe(200)
    expect(foliosLibres([vencido, vigente], HOY)).toBe(2)
    expect(siguienteFolio([vencido], HOY)).toBeNull()
  })
})

describe('recargar cuando quedan pocos', () => {
  it('con menos de 10 libres se apartan más', () => {
    expect(hayQueApartar(0)).toBe(true)
    expect(hayQueApartar(9)).toBe(true)
    expect(hayQueApartar(10)).toBe(false)
    expect(foliosLibres([bloque(1, 30, { usados: Array.from({ length: 21 }, (_, i) => i + 1) })], HOY)).toBe(9)
  })
})

describe('juntar con el servidor', () => {
  const delServidor = (desde: number, hasta: number, usados: number[], venceEl = '2027-04-30') => ({
    reservaId: `r-${desde}`,
    tipoDte: 39,
    cafId: 'caf-1',
    desde,
    hasta,
    venceEl,
    usados,
    quedan: hasta - desde + 1 - usados.length,
  })

  it('suma los usados: lo usado en la cola no vuelve a quedar libre', () => {
    // La caja usó el 1201 y el 1202 sin internet; el servidor solo recibió el 1201.
    const local = bloque(1201, 1230, { usados: [1201, 1202] })
    const r = juntarConElServidor([local], [delServidor(1201, 1230, [1201])], DONDE, HOY)
    expect(r.guardar).toHaveLength(1)
    expect(r.guardar[0].usados).toEqual([1201, 1202])
    expect(siguienteFolio(r.guardar, HOY)?.folio).toBe(1203)
  })

  it('trae los bloques que la caja no tenía, con sus usados', () => {
    const r = juntarConElServidor([], [delServidor(50, 59, [50])], DONDE, HOY)
    expect(r.guardar[0]).toMatchObject({ desde: 50, hasta: 59, usados: [50], negocio: 'almacen', dispositivoId: DONDE.dispositivoId })
  })

  it('no borra un bloque que el servidor no listó (pudo apartarlo otra pestaña)', () => {
    const r = juntarConElServidor([bloque(300, 329, { usados: [300] })], [], DONDE, HOY)
    expect(r.guardar.map((b) => b.desde)).toEqual([300])
    expect(r.borrar).toEqual([])
  })

  it('los anulados desde Configuración no se imprimen: cuentan como usados', () => {
    // La caja tenía libres del 1201 al 1210; el dueño la dio por perdida y se anularon del 1203 al 1210.
    const local = bloque(1201, 1210, { usados: [1201] })
    const anulados = [1203, 1204, 1205, 1206, 1207, 1208, 1209, 1210]
    const r = juntarConElServidor([local], [{ ...delServidor(1201, 1210, [1201]), anulados, quedan: 1 }], DONDE, HOY)
    expect(r.guardar[0].usados).toEqual([1201, ...anulados])
    expect(foliosLibres(r.guardar, HOY)).toBe(1)
    expect(siguienteFolio(r.guardar, HOY)?.folio).toBe(1202)
    // Usado el último libre, no queda ninguno: nunca sale un anulado.
    expect(siguienteFolio([conElFolioUsado(r.guardar[0], 1202)], HOY)).toBeNull()
  })

  it('un bloque con todo usado o anulado en el servidor se borra del computador', () => {
    const local = bloque(20, 23, { usados: [20] })
    const r = juntarConElServidor([local], [{ ...delServidor(20, 23, [20]), anulados: [21, 22, 23], quedan: 0 }], DONDE, HOY)
    expect(r.guardar).toEqual([])
    expect(r.borrar).toEqual([local.clave])
  })

  it('el servidor de antes no manda anulados y todo sigue igual', () => {
    expect(noDisponibles({ usados: [3, 1] })).toEqual([1, 3])
    expect(noDisponibles({ usados: [1], anulados: [2, 1] })).toEqual([1, 2])
  })

  it('borra los vencidos y los que el servidor ya recibió enteros', () => {
    const vencido = bloque(1, 2, { venceEl: '2026-10-01' })
    const completo = bloque(10, 11, { usados: [10, 11] })
    const r = juntarConElServidor([vencido, completo], [delServidor(10, 11, [10, 11])], DONDE, HOY)
    expect(r.guardar).toEqual([])
    expect(r.borrar.sort()).toEqual([vencido.clave, completo.clave].sort())
  })
})

describe('cuándo la venta sin internet lleva folio propio', () => {
  const base = { tipoDocumento: 'boleta' as const, emiteConSii: true, afecta: true, conEmisor: true, yaSeMando: false }

  it('la boleta afecta de un negocio que emite, con emisor y que nunca salió', () => {
    expect(llevaFolioPropio(base)).toBe(true)
  })

  it('si no, sale el comprobante provisorio', () => {
    expect(llevaFolioPropio({ ...base, tipoDocumento: 'ticket' })).toBe(false)
    expect(llevaFolioPropio({ ...base, tipoDocumento: 'factura' })).toBe(false)
    expect(llevaFolioPropio({ ...base, emiteConSii: false })).toBe(false)
    // Toda exenta es boleta exenta (41): otro tipo de folio, que la caja no aparta.
    expect(llevaFolioPropio({ ...base, afecta: false })).toBe(false)
    expect(llevaFolioPropio({ ...base, conEmisor: false })).toBe(false)
    // Ya se mandó y no se supo si llegó: el servidor pudo ponerle su folio.
    expect(llevaFolioPropio({ ...base, yaSeMando: true })).toBe(false)
  })
})

describe('el papel de la boleta sin internet', () => {
  const papel: DatosTicket = {
    negocio: 'Almacén Rosita',
    emisor: null,
    tipoDocumento: 'boleta',
    correlativo: null,
    folio: null,
    fecha: HOY.toISOString(),
    lineas: [{ descripcion: 'Pan', cantidad: 1, precioUnitario: 1190, total: 1190 }],
    neto: 1000,
    exento: 0,
    iva: 190,
    total: 1190,
    timbrePng: 'blob:timbre-viejo',
  }

  it('lleva el folio, "BOLETA ELECTRÓNICA" y "Verifique en www.sii.cl", sin timbre', () => {
    const boleta = papelDeLaBoletaSinInternet(papel, 1203, 39)
    expect(boleta).toMatchObject({ folio: 1203, tipoDte: 39, tipoDocumento: 'boleta', timbrePng: null, qrPng: null })
    const piezas = piezasDelPapel(boleta)
    expect(piezas.titulo).toBe('BOLETA ELECTRÓNICA')
    expect(piezas.numero).toBe('N° 1203')
    expect(piezas.conLeyendaSii).toBe(true)
    expect(piezas.conTimbre).toBe(false)
    expect(piezas.noValidoComo).toBeNull()
    expect(piezas.folioPendiente).toBe(false)
  })
})

describe('lo que se ve', () => {
  it('el aviso discreto, solo sin internet y con pocos', () => {
    expect(avisoDeFoliosPropios({ enLinea: false, emiteConSii: true, libres: 3 })).toBe(
      'Quedan 3 boletas sin internet; después sale un comprobante provisorio.',
    )
    expect(avisoDeFoliosPropios({ enLinea: false, emiteConSii: true, libres: 1 })).toBe(
      'Queda 1 boleta sin internet; después sale un comprobante provisorio.',
    )
    expect(avisoDeFoliosPropios({ enLinea: false, emiteConSii: true, libres: 0 })).toBe(
      'No quedan boletas sin internet: sale un comprobante provisorio.',
    )
    expect(avisoDeFoliosPropios({ enLinea: true, emiteConSii: true, libres: 3 })).toBeNull()
    expect(avisoDeFoliosPropios({ enLinea: false, emiteConSii: false, libres: 0 })).toBeNull()
    expect(avisoDeFoliosPropios({ enLinea: false, emiteConSii: true, libres: 25 })).toBeNull()
  })

  it('la línea de la pantalla Caja', () => {
    expect(lineaDeLosFolios(28)).toBe('Esta caja tiene 28 boletas para vender sin internet.')
    expect(lineaDeLosFolios(1)).toBe('Esta caja tiene 1 boleta para vender sin internet.')
    expect(lineaDeLosFolios(0)).toBe('Esta caja no tiene boletas para vender sin internet: sin conexión sale un comprobante provisorio.')
  })
})
