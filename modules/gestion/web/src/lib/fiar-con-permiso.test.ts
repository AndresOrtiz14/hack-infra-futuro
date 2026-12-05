import { describe, expect, it } from 'vitest'
import { grillaDeMedios, medioSinFiado, mediosQuePuedeUsar, puedeFiar } from './fiar-con-permiso'
import type { Me } from '../api/types'

const persona = (modulos: string[], esAdmin = false): Me => ({
  usuarioId: 'u1',
  tenantId: 't1',
  esAdmin,
  modulos,
})

const MEDIOS = [
  { id: 'efectivo', label: 'Efectivo' },
  { id: 'debito', label: 'Débito' },
  { id: 'credito', label: 'Crédito' },
  { id: 'transferencia', label: 'Transf.' },
  { id: 'fiado', label: 'Fiado' },
]

const CON_FIADO = ['ventas', 'cuenta_corriente']

describe('Quién puede fiar', () => {
  it('el dueño fía', () => {
    expect(puedeFiar(persona([], true), CON_FIADO)).toBe(true)
  })

  /**
   * EL CASO DEL ENCARGO. El cajero tenía Ventas y no Fiado, y el botón "Fiado"
   * estaba igual: fiaba, la deuda quedaba anotada en la cuenta del cliente, y
   * el aviso de al lado ("ya te debe $84.000") le llegaba vacío porque la lista
   * de deudores sí pide el permiso. Fiaba a ciegas.
   */
  it('el cajero sin el permiso de Fiado no fía', () => {
    expect(puedeFiar(persona(['ventas']), CON_FIADO)).toBe(false)
  })

  it('con el permiso de Fiado, sí', () => {
    expect(puedeFiar(persona(['ventas', 'cuenta_corriente']), CON_FIADO)).toBe(true)
  })

  it('y si el negocio apagó el fiado, no fía nadie', () => {
    expect(puedeFiar(persona(['ventas', 'cuenta_corriente']), ['ventas'])).toBe(false)
  })
})

describe('Los medios del mostrador', () => {
  it('al que no fía no se le ofrece', () => {
    const ids = mediosQuePuedeUsar(MEDIOS, false).map((m) => m.id)

    expect(ids).toEqual(['efectivo', 'debito', 'credito', 'transferencia'])
  })

  it('al que fía se le ofrecen todos', () => {
    expect(mediosQuePuedeUsar(MEDIOS, true)).toHaveLength(5)
  })

  it('no toca la lista que recibe', () => {
    mediosQuePuedeUsar(MEDIOS, false)

    expect(MEDIOS).toHaveLength(5)
  })
})

describe('El medio que queda elegido', () => {
  /**
   * Sin esto, "fiado" podía quedar elegido (viene del intento anterior) sin
   * ningún botón prendido en pantalla, y el cobro salía a crédito sin que nadie
   * lo hubiera pedido.
   */
  it('deja de ser fiado cuando la persona no puede fiar', () => {
    expect(medioSinFiado('fiado', false, 'efectivo')).toBe('efectivo')
  })

  it('y se respeta cuando sí puede', () => {
    expect(medioSinFiado('fiado', true, 'efectivo')).toBe('fiado')
  })

  it('a los demás medios no les hace nada', () => {
    expect(medioSinFiado('debito', false, 'efectivo')).toBe('debito')
  })
})

describe('El ancho de la fila de medios', () => {
  it('con los cinco de siempre, cinco columnas', () => {
    expect(grillaDeMedios(5)).toBe('grid-cols-5')
  })

  it('al que no fía le quedan cuatro', () => {
    expect(grillaDeMedios(4)).toBe('grid-cols-4')
  })

  /**
   * EL CASO QUE SE VIENE. En el equipo con máquina integrada, débito y crédito
   * son un solo botón ("Tarjeta"): cuatro medios. Si además el cajero no puede
   * fiar, quedan TRES, y con la cuenta escrita a mano ("cinco o cuatro") esos
   * tres botones salían estirados a lo ancho de cuatro columnas.
   */
  it('y en la máquina, sin fiar, le quedan tres', () => {
    expect(grillaDeMedios(3)).toBe('grid-cols-3')
  })

  it('nunca devuelve una clase armada en tiempo de ejecución', () => {
    const escritas = new Set(['grid-cols-5', 'grid-cols-4', 'grid-cols-3', 'grid-cols-2'])
    for (let cuantos = 0; cuantos <= 6; cuantos++) {
      expect(escritas).toContain(grillaDeMedios(cuantos))
    }
  })
})
