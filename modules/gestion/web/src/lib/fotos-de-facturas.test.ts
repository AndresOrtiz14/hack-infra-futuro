import { describe, expect, it } from 'vitest'
import type { FotoDeFactura, RenglonLeido } from '../api/proveedores'
import { avisosDeLaBandeja, cuadritosDelQr, direccionDelQr, estadoDeLaFoto, hayQueMirar, nombreDeLaFoto } from './fotos-de-facturas'

const foto = (cambios: Partial<FotoDeFactura>): FotoDeFactura => ({
  id: 'f1',
  estado: 'lista',
  motivo: null,
  queHacer: null,
  recibidaEn: '2026-11-10T12:00:00Z',
  rutEmisor: '76481230-1',
  razonSocialEmisor: 'Distribuidora del Sur',
  folio: 184302,
  tipoDte: 33,
  montoTotal: 122964,
  ...cambios,
})

const renglon = (por?: string): RenglonLeido =>
  ({
    numero: 1,
    nombre: 'BEBIDA 3LT',
    propuesta: por === undefined ? null : { productoId: 'p1', por },
  }) as unknown as RenglonLeido

describe('el QR de fotos', () => {
  it('abre la página del celular del mismo sitio', () => {
    expect(direccionDelQr('https://botisanandres.higestio.com/', 'abc')).toBe('https://botisanandres.higestio.com/foto/abc')
  })

  it('arma un QR cuadrado con sus tres esquinas de búsqueda', () => {
    const q = cuadritosDelQr('https://botisanandres.higestio.com/foto/ABCDEFGHIJKLMNOPQRSTUVWXYZ012345')
    expect(q.length).toBeGreaterThanOrEqual(21)
    expect(q.every((fila) => fila.length === q.length)).toBe(true)
    // La esquina de arriba a la izquierda es un cuadrado oscuro de 7.
    expect(q[0].slice(0, 7).every(Boolean)).toBe(true)
    expect(q[6].slice(0, 7).every(Boolean)).toBe(true)
  })
})

describe('la bandeja de fotos', () => {
  it('dice el estado en palabras', () => {
    expect(estadoDeLaFoto(foto({ estado: 'leyendo' })).texto).toBe('Leyendo')
    expect(estadoDeLaFoto(foto({ estado: 'lista' })).tono).toBe('green')
    expect(estadoDeLaFoto(foto({ estado: 'otra_foto' })).texto).toBe('Saca otra')
    expect(estadoDeLaFoto(foto({ estado: 'no_se_pudo' })).tono).toBe('amber')
  })

  it('el nombre es el proveedor si ya se leyó', () => {
    expect(nombreDeLaFoto(foto({}))).toBe('Distribuidora del Sur')
    expect(nombreDeLaFoto(foto({ estado: 'leyendo', razonSocialEmisor: null }))).toBe('Leyendo la foto')
  })
})

describe('qué renglón hay que mirar', () => {
  it('lo no reconocido y lo parecido se miran; lo seguro va plegado', () => {
    expect(hayQueMirar(renglon())).toBe(true)
    expect(hayQueMirar(renglon('parecido'))).toBe(true)
    expect(hayQueMirar(renglon('sku_a_revisar'))).toBe(true)
    expect(hayQueMirar(renglon('memoria'))).toBe(false)
    expect(hayQueMirar(renglon('codigo_de_barras'))).toBe(false)
    expect(hayQueMirar(renglon('sku'))).toBe(false)
  })
})

describe('los avisos de la bandeja', () => {
  it('avisa la foto nueva y la que quedó lista, y nada si no cambió', () => {
    const antes = new Map<string, FotoDeFactura['estado']>([['f1', 'leyendo']])
    expect(avisosDeLaBandeja(antes, [foto({ id: 'f1', estado: 'lista' })])).toEqual([
      'Distribuidora del Sur: lista para revisar.',
    ])
    expect(avisosDeLaBandeja(antes, [foto({ id: 'f2', estado: 'leyendo', razonSocialEmisor: null })])).toEqual([
      'Llegó una factura por foto. La estamos leyendo.',
    ])
    expect(avisosDeLaBandeja(antes, [foto({ id: 'f1', estado: 'leyendo' })])).toEqual([])
  })

  it('avisa la que hay que repetir, con o sin proveedor', () => {
    const antes = new Map<string, FotoDeFactura['estado']>([['f1', 'leyendo']])
    expect(avisosDeLaBandeja(antes, [foto({ id: 'f1', estado: 'otra_foto', razonSocialEmisor: null })])).toEqual([
      'Hay que sacarle otra foto a una factura por foto.',
    ])
    expect(avisosDeLaBandeja(antes, [foto({ id: 'f1', estado: 'no_se_pudo' })])).toEqual([
      'No se pudo leer la factura de Distribuidora del Sur.',
    ])
  })
})
