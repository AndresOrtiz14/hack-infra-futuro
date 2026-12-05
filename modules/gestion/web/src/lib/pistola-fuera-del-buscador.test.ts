import { describe, expect, it } from 'vitest'
import {
  LECTOR_VACIO,
  PAUSA_DE_LA_PISTOLA_MS,
  teclaEnUnCampo,
  vaAlBuscadorSinCampo,
  vencioLaPausa,
  type EstadoDelLector,
  type QueHacer,
} from './pistola-fuera-del-buscador'

/** Pasa las teclas con su hora y junta lo que hay que hacer con cada una. */
function teclear(teclas: Array<[string, number]>): { haceres: QueHacer[]; estado: EstadoDelLector } {
  let estado = LECTOR_VACIO
  const haceres: QueHacer[] = []
  for (const [tecla, hora] of teclas) {
    const r = teclaEnUnCampo(estado, tecla, hora)
    estado = r.estado
    haceres.push(r.hacer)
  }
  return { haceres, estado }
}

describe('La pistola con el cursor en Descuento o en "Paga con" (auditoría del 03-11-2026)', () => {
  it('la leche escaneada en Descuento va al buscador, y Descuento no recibe nada', () => {
    // 7802920501123 a 8 ms por tecla y Enter, como manda una pistola.
    const codigo = '7802920501123'
    const teclas: Array<[string, number]> = [...codigo].map((c, i) => [c, 1000 + i * 8])
    teclas.push(['Enter', 1000 + codigo.length * 8])

    const { haceres } = teclear(teclas)

    expect(haceres.slice(0, -1).every((h) => h.tipo === 'retener')).toBe(true)
    expect(haceres.at(-1)).toEqual({ tipo: 'al-buscador', codigo })
  })

  it('una persona que escribe 5000 en Descuento lo ve escrito, tecla por tecla', () => {
    // Entre tecla y tecla una persona deja 120 ms: cada una se suelta sola al
    // vencer la pausa.
    let estado = LECTOR_VACIO
    let escrito = ''
    for (const [i, c] of [...'5000'].entries()) {
      const r = teclaEnUnCampo(estado, c, 1000 + i * 120)
      expect(r.hacer).toEqual({ tipo: 'retener' })
      const vencida = vencioLaPausa(r.estado)
      escrito += vencida.texto
      estado = vencida.estado
    }
    expect(escrito).toBe('5000')
    // Y el Enter de la persona sigue su curso.
    expect(teclaEnUnCampo(estado, 'Enter', 2000).hacer).toEqual({ tipo: 'pasar' })
  })

  it('si la pausa no alcanzó a vencer, la tecla lenta suelta lo de antes y empieza a esperar', () => {
    const { haceres } = teclear([
      ['5', 1000],
      ['0', 1000 + PAUSA_DE_LA_PISTOLA_MS + 50],
    ])
    expect(haceres).toEqual([{ tipo: 'retener' }, { tipo: 'soltar', texto: '5' }])
  })

  it('dos dígitos muy seguidos y Enter no son un código: se escriben donde estaba el cursor', () => {
    const { haceres } = teclear([
      ['1', 1000],
      ['0', 1010],
      ['Enter', 1020],
    ])
    expect(haceres.at(-1)).toEqual({ tipo: 'soltar', texto: '10' })
  })

  it('Borrar o una flecha sueltan lo retenido antes de actuar', () => {
    const { haceres } = teclear([
      ['3', 1000],
      ['Backspace', 1010],
    ])
    expect(haceres.at(-1)).toEqual({ tipo: 'soltar', texto: '3' })
  })
})

describe('La pistola con el cursor en ninguna parte (después de cobrar)', () => {
  const base = { conModificador: false, enUnCampo: false, hayVentanaEncima: false }

  it('un dígito sin campo va al buscador', () => {
    expect(vaAlBuscadorSinCampo({ ...base, tecla: '7' })).toBe(true)
  })

  it('no se lleva las teclas de un campo, de una ventana abierta ni los atajos', () => {
    expect(vaAlBuscadorSinCampo({ ...base, tecla: '7', enUnCampo: true })).toBe(false)
    expect(vaAlBuscadorSinCampo({ ...base, tecla: '7', hayVentanaEncima: true })).toBe(false)
    expect(vaAlBuscadorSinCampo({ ...base, tecla: 'c', conModificador: true })).toBe(false)
    expect(vaAlBuscadorSinCampo({ ...base, tecla: 'Enter' })).toBe(false)
    expect(vaAlBuscadorSinCampo({ ...base, tecla: ' ' })).toBe(false)
    expect(vaAlBuscadorSinCampo({ ...base, tecla: 'F2' })).toBe(false)
  })
})
