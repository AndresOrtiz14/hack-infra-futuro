import { describe, expect, it } from 'vitest'
import { ICONO_DEL_MENU } from './menu'

/**
 * LOS ÍCONOS DEL MENÚ LATERAL VAN DEL COLOR DEL TEMA, TODOS (pedido del
 * 04-11-2026). Antes solo el de la pantalla actual; el resto quedaba gris.
 *
 * Se lee el código porque el menú necesita la sesión, el negocio y el router
 * para dibujarse, y lo que hay que cuidar es una sola cosa: que cada ícono del
 * menú lleve la clase compartida y no una propia.
 */
const FUENTES = import.meta.glob<string>(
  ['/src/components/AppLayout.tsx', '/src/components/AyudaDelMenu.tsx', '/src/components/recorrido/EntradaDelRecorrido.tsx'],
  { query: '?raw', import: 'default', eager: true },
)
const fuente = (archivo: string) => FUENTES[`/src/components/${archivo}`]

describe('los íconos del menú lateral', () => {
  it('el color es el del tema: el acento que elige cada negocio', () => {
    expect(ICONO_DEL_MENU).toBe('text-acento')
  })

  it('CADA ÍTEM del menú, esté o no en su pantalla, lleva el color', () => {
    expect(fuente('AppLayout.tsx')).toContain('<Icono nombre={icono} className={ICONO_DEL_MENU} />')
    // Ya no depende de si está activo.
    expect(fuente('AppLayout.tsx')).not.toContain("className={activo ? 'text-acento' : ''}")
  })

  it('también la ayuda (correo y WhatsApp) y "Aprende a usarlo", en el pie', () => {
    expect(fuente('AyudaDelMenu.tsx').match(/<Icono nombre="ayuda" className=\{ICONO_DEL_MENU\} \/>/g)).toHaveLength(2)
    expect(fuente('recorrido/EntradaDelRecorrido.tsx')).toContain('<Icono nombre="carta" className={ICONO_DEL_MENU} />')
  })
})
