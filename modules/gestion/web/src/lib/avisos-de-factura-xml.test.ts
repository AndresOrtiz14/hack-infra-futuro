import { describe, expect, it } from 'vitest'
import { avisoDeFactura, avisosDeFactura } from './avisos-de-factura-xml'

// Las frases tal como las arma el servidor (leer-factura-del-proveedor y
// cuadrar-documento en el backend).
const GUIA = 'Esta factura junta la guía de despacho (4567). Si esa mercadería ya la ingresaste cuando llegó, no la confirmes: se sumaría dos veces.'
const GUIAS = 'Esta factura junta 2 guías de despacho (11, 12). Si esa mercadería ya la ingresaste cuando llegó, no la confirmes: se sumaría dos veces.'
const ENVASES = 'La garantía de los envases ($3.600) no es mercadería: no se suma al costo de los productos.'
const ENVASES_APARTE = 'La garantía de los envases ($3.600) no es mercadería ni parte del total de la factura: se le paga aparte al proveedor.'
const RUT =
  'Tu negocio no tiene su RUT anotado en Configuración, así que no podemos comprobar que esta factura venga a tu nombre. Viene a nombre de Botillería San Andrés SpA (RUT 76.123.456-7).'

describe('avisos de la factura subida en XML', () => {
  it('la guía de despacho es peligro y va primero, aunque el servidor la mande al medio', () => {
    const avisos = avisosDeFactura([ENVASES, GUIA, RUT])
    expect(avisos.map((a) => a.gravedad)).toEqual(['peligro', 'revisar', 'informa'])
    expect(avisos[0].texto).toContain('guía de despacho 4567')
    expect(avisos[0].texto).toContain('dos veces')
  })

  it('varias guías dicen cuántas y cuáles', () => {
    expect(avisoDeFactura(GUIAS).texto).toMatch(/^Trae 2 guías de despacho 11, 12\./)
  })

  it('cada aviso queda más corto que la frase del servidor', () => {
    for (const a of [GUIA, ENVASES, ENVASES_APARTE, RUT]) {
      expect(avisoDeFactura(a).texto.length).toBeLessThan(a.length)
    }
  })

  it('el RUT que falta conserva a nombre de quién viene', () => {
    expect(avisoDeFactura(RUT).texto).toContain('Viene a nombre de Botillería San Andrés SpA (RUT 76.123.456-7).')
  })

  it('la garantía conserva el monto y si se paga aparte', () => {
    expect(avisoDeFactura(ENVASES).texto).toBe('Garantía de envases ($3.600): no es mercadería y no va al costo.')
    expect(avisoDeFactura(ENVASES_APARTE).texto).toContain('se le paga aparte')
  })

  it('lo cargado a mano es peligro y no se reescribe', () => {
    const t = 'Parece que esta factura ya la cargaste a mano con el número F-123. Si es la misma, no la confirmes.'
    expect(avisoDeFactura(t)).toMatchObject({ gravedad: 'peligro', texto: t })
  })

  it('una frase desconocida no se pierde: va tal cual para revisar', () => {
    expect(avisoDeFactura('Algo nuevo que dijo el servidor.')).toMatchObject({
      gravedad: 'revisar',
      texto: 'Algo nuevo que dijo el servidor.',
    })
  })

  describe('con el código que manda el servidor', () => {
    // Reescribir una frase en el servidor dejaba la guía de despacho como un
    // aviso cualquiera: con el código, la gravedad no depende de las palabras.
    it('la guía es peligro y va primero aunque la frase sea otra', () => {
      const avisos = avisosDeFactura([
        { codigo: 'GARANTIA_DE_ENVASES', gravedad: 'informa', texto: ENVASES },
        { codigo: 'GUIA_YA_INGRESADA', gravedad: 'peligro', texto: 'Ojo: esto viene con guías anteriores.' },
      ])
      expect(avisos[0]).toEqual({ gravedad: 'peligro', texto: 'Ojo: esto viene con guías anteriores.' })
      expect(avisos[1].texto).toBe('Garantía de envases ($3.600): no es mercadería y no va al costo.')
    })

    it('con la frase de siempre, se acorta igual que antes', () => {
      expect(avisoDeFactura({ codigo: 'GUIA_YA_INGRESADA', gravedad: 'peligro', texto: GUIA }).texto).toBe(
        avisoDeFactura(GUIA).texto,
      )
      expect(avisoDeFactura({ codigo: 'RUT_SIN_CARGAR', gravedad: 'revisar', texto: RUT })).toMatchObject({
        gravedad: 'revisar',
        texto: avisoDeFactura(RUT).texto,
      })
    })

    it('una frase que antes caía en "revisar" por no reconocerse queda con la gravedad del código', () => {
      const t = 'Este proveedor estaba fuera de tu lista y vuelve a quedar activo.'
      expect(avisoDeFactura(t).gravedad).toBe('revisar')
      expect(avisoDeFactura({ codigo: 'PROVEEDOR_QUITADO', gravedad: 'informa', texto: t }).gravedad).toBe('informa')
    })

    it('un código que la pantalla no conoce usa la gravedad del servidor, y sin ella se revisa', () => {
      expect(avisoDeFactura({ codigo: 'ALGO_NUEVO', gravedad: 'peligro', texto: 'Nuevo.' }).gravedad).toBe('peligro')
      expect(avisoDeFactura({ codigo: 'ALGO_NUEVO', gravedad: 'rarísimo', texto: 'Nuevo.' }).gravedad).toBe('revisar')
    })
  })
})
