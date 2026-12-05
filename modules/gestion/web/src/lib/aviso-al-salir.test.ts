import { describe, expect, it } from 'vitest'
import { salidaInterna } from './aviso-al-salir'

const aqui = { origin: 'https://higestio.com', pathname: '/precio-del-dia', search: '' }

function clicEn(href: string | null, extra: Partial<MouseEvent> = {}, target = '') {
  const enlace = href === null ? null : { href: new URL(href, aqui.origin).href, target, getAttribute: () => href }
  return {
    target: { closest: () => enlace } as unknown as EventTarget,
    button: 0,
    metaKey: false,
    ctrlKey: false,
    shiftKey: false,
    altKey: false,
    defaultPrevented: false,
    ...extra,
  }
}

describe('salir de la pantalla con cambios sin guardar', () => {
  it('un enlace del menú a otra pantalla se pregunta', () => {
    expect(salidaInterna(clicEn('/productos'), aqui)).toBe('/productos')
  })

  it('lo que no es salir de la pantalla no se pregunta', () => {
    expect(salidaInterna(clicEn(null), aqui)).toBeNull()
    expect(salidaInterna(clicEn('/precio-del-dia'), aqui)).toBeNull()
    expect(salidaInterna(clicEn('https://www.sii.cl'), aqui)).toBeNull()
    expect(salidaInterna(clicEn('/productos', { ctrlKey: true }), aqui)).toBeNull()
    expect(salidaInterna(clicEn('/productos', {}, '_blank'), aqui)).toBeNull()
  })
})
