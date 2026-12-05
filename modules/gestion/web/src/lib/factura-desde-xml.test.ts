import { describe, expect, it } from 'vitest'
import type { FacturaLeida } from '../api/proveedores'
import {
  avisoDeCaja,
  avisoDelArchivo,
  comoSeReconocio,
  eleccionesIniciales,
  enBase64,
  loQueImpideConfirmar,
  renglonesParaCargar,
  propuestaDeIla,
  renglonesQueFaltan,
  textoDeLaCaja,
} from './factura-desde-xml'

const renglon = (numero: number, nombre: string, propuesta: FacturaLeida['renglones'][0]['propuesta']) => ({
  numero,
  nombre,
  descripcion: null,
  codigo: null,
  cantidad: 1,
  unidad: null,
  precioUnitario: 1000,
  montoNeto: 1000,
  impuestoAdicional: 0,
  exento: false,
  propuesta,
})

const factura = (cambios: Partial<FacturaLeida> = {}): FacturaLeida => ({
  tipoDte: 33,
  nombreDocumento: 'Factura electrónica',
  folio: 4521,
  fecha: '2026-10-09',
  fechaVencimiento: null,
  emisor: { rut: '96989120-4', rutFormateado: '96.989.120-4', razonSocial: 'Distribuidora', giro: null },
  proveedor: null,
  totales: { neto: 3000, iva: 570, otrosImpuestos: 0, total: 3570 },
  renglones: [
    renglon(1, 'CERVEZA', { productoId: 'cerveza', por: 'codigo_de_barras', enBultos: true }),
    renglon(2, 'MANI', { productoId: 'mani', por: 'parecido', enBultos: false }),
    renglon(3, 'FLETE', null),
  ],
  impedimento: null,
  advertencias: [],
  ...cambios,
})

describe('la factura desde el XML en la pantalla', () => {
  it('parte de lo que propuso el servidor, incluida la caja', () => {
    expect(eleccionesIniciales(factura())).toEqual({
      1: { productoId: 'cerveza', enBultos: true, omitir: false, guardarIla: true },
      2: { productoId: 'mani', enBultos: false, omitir: false, guardarIla: true },
      3: { productoId: '', enBultos: false, omitir: false, guardarIla: true },
    })
  })

  it('la caja que propuso el servidor (por su código) viaja con su presentación', () => {
    const f = factura({
      renglones: [
        renglon(1, 'CRISTAL CJ24', { productoId: 'cerveza', por: 'codigo_de_barras', enBultos: true, presentacionId: 'caja-24' }),
      ],
    })
    const e = eleccionesIniciales(f)
    expect(e[1]).toMatchObject({ presentacionId: 'caja-24', enBultos: true })
    expect(renglonesParaCargar(f, e)).toEqual([{ numero: 1, productoId: 'cerveza', enBultos: true, presentacionId: 'caja-24' }])
    // Elegir unidades sueltas la saca.
    expect(renglonesParaCargar(f, { 1: { ...e[1], presentacionId: '', enBultos: false } })).toEqual([
      { numero: 1, productoId: 'cerveza', enBultos: false },
    ])
  })

  it('el SKU se nombra como algo seguro', () => {
    expect(comoSeReconocio('sku')).toEqual({ texto: 'por tu SKU', tono: 'green' })
    // Revisión del 24-10: el SKU con un nombre que no se parece se mira, en ámbar.
    expect(comoSeReconocio('sku_a_revisar')).toEqual({ texto: 'por tu SKU, revísalo', tono: 'amber' })
  })

  it('el renglón sin propuesta falta, y lo dice con su nombre', () => {
    const f = factura()
    const e = eleccionesIniciales(f)
    expect(renglonesQueFaltan(f, e).map((r) => r.nombre)).toEqual(['FLETE'])
    expect(loQueImpideConfirmar(f, e)).toBe('Falta elegir el producto de "FLETE".')
  })

  it('marcarlo como que no es mercadería deja confirmar', () => {
    const f = factura()
    const e = { ...eleccionesIniciales(f), 3: { productoId: '', enBultos: false, omitir: true, guardarIla: true } }
    expect(loQueImpideConfirmar(f, e)).toBeNull()
    expect(renglonesParaCargar(f, e)).toEqual([
      { numero: 1, productoId: 'cerveza', enBultos: true },
      { numero: 2, productoId: 'mani', enBultos: false },
      { numero: 3, omitir: true },
    ])
  })

  it('si nada es mercadería, manda a registrarlo como gasto', () => {
    const f = factura()
    const todo = { productoId: '', enBultos: false, omitir: true, guardarIla: false }
    expect(loQueImpideConfirmar(f, { 1: todo, 2: todo, 3: todo })).toMatch(/regístralo como gasto/)
  })

  it('lo que impide cargarla desde el servidor manda sobre todo lo demás', () => {
    const f = factura({ impedimento: { codigo: 'FACTURA_COMPRA_REPETIDA', mensaje: 'Ya está cargada.' } })
    expect(loQueImpideConfirmar(f, eleccionesIniciales(f))).toBe('Ya está cargada.')
  })

  it('lo parecido se marca para revisar; lo del código de barras, no', () => {
    expect(comoSeReconocio('parecido')?.tono).toBe('amber')
    expect(comoSeReconocio('codigo_de_barras')?.tono).toBe('green')
    expect(comoSeReconocio(undefined)).toBeNull()
  })

  it('en cajas sin saber cuánto trae la caja: lo avisa antes de que entre mal', () => {
    const enCajas = { productoId: 'x', enBultos: true, omitir: false, guardarIla: false }
    expect(avisoDeCaja(enCajas, { unidadesPorBulto: null })).toMatch(/no dice cuántas unidades/)
    expect(avisoDeCaja(enCajas, { unidadesPorBulto: 24 })).toBeNull()
    expect(avisoDeCaja({ ...enCajas, enBultos: false }, { unidadesPorBulto: null })).toBeNull()
  })

  it('dice cómo viene la caja', () => {
    expect(textoDeLaCaja({ presentacion: 'Caja de 24 latas', unidadesPorBulto: 24 })).toBe('Caja de 24 latas')
    expect(textoDeLaCaja({ presentacion: null, unidadesPorBulto: 12 })).toBe('Caja de 12')
    expect(textoDeLaCaja({})).toBeNull()
  })

  it('el archivo viaja tal cual: la eñe en ISO-8859-1 no se rompe', () => {
    // "PIÑA" en ISO-8859-1 es 50 49 D1 41. Leído como texto en el navegador se
    // rompía; en base64 llega intacto al servidor.
    expect(enBase64(new Uint8Array([0x50, 0x49, 0xd1, 0x41]))).toBe('UEnRQQ==')
  })

  it('el PDF y el ZIP se atajan antes de mandarlos', () => {
    expect(avisoDelArchivo('Factura 4521.PDF')).toMatch(/Sube el XML/)
    expect(avisoDelArchivo('dte.zip')).toMatch(/Descomprímelo/)
    expect(avisoDelArchivo('DTE_33_4521.xml')).toBeNull()
  })

  describe('el impuesto a las bebidas del renglón (IL2)', () => {
    const eleccion = { productoId: 'pisco', enBultos: false, omitir: false, guardarIla: true }

    it('propone guardarlo cuando la factura lo cobra y la ficha no lo tiene', () => {
      expect(propuestaDeIla({ codigoIla: '24' }, eleccion, { codigoIla: null })).toEqual({
        tipo: 'guardar',
        texto: 'Este producto paga impuesto a las bebidas (Licores y destilados · 31,5 %). ¿Guardarlo en su ficha?',
      })
    })

    it('avisa cuando la ficha dice otro, sin proponer pisarlo', () => {
      expect(propuestaDeIla({ codigoIla: '24' }, eleccion, { codigoIla: '25' })?.tipo).toBe('distinto')
    })

    it('no dice nada si ya calza, si no trae código o si no es mercadería', () => {
      expect(propuestaDeIla({ codigoIla: '24' }, eleccion, { codigoIla: '24' })).toBeNull()
      expect(propuestaDeIla({ codigoIla: null }, eleccion, { codigoIla: null })).toBeNull()
      expect(propuestaDeIla({ codigoIla: '24' }, { ...eleccion, omitir: true }, { codigoIla: null })).toBeNull()
    })

    it('al confirmar pide guardarlo solo en los renglones que traen código y siguen marcados', () => {
      const f = factura({
        renglones: [
          { ...renglon(1, 'PISCO', { productoId: 'pisco', por: 'codigo_de_barras', enBultos: false }), codigoIla: '24' },
          { ...renglon(2, 'VINO', { productoId: 'vino', por: 'codigo_de_barras', enBultos: false }), codigoIla: '25' },
          renglon(3, 'MANI', { productoId: 'mani', por: 'parecido', enBultos: false }),
        ],
      })
      const e = eleccionesIniciales(f)
      e[2] = { ...e[2], guardarIla: false }
      expect(renglonesParaCargar(f, e)).toEqual([
        { numero: 1, productoId: 'pisco', enBultos: false, guardarIla: true },
        { numero: 2, productoId: 'vino', enBultos: false },
        { numero: 3, productoId: 'mani', enBultos: false },
      ])
    })
  })
})
