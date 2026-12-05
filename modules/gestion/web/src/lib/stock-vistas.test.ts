import { describe, expect, it } from 'vitest'
import {
  hayQueLlevarALaVista,
  parametroCanonico,
  vistaDesdeParametro,
  vistaPermitida,
} from '../lib/stock-vistas'

/**
 * QUE EL ÍTEM DEL MENÚ ABRA STOCK EN SU PARTE.
 *
 * "Vencimientos" y "Mermas" no son pantallas nuevas: son partes de Stock, y el
 * ítem del menú lleva a `/inventario?ver=...`. Si esta traducción se rompe, el
 * ítem sigue funcionando pero deja a la persona en el Stock de siempre, y desde
 * afuera parece que el menú no hizo nada.
 */
describe('a qué parte de Stock lleva la dirección', () => {
  it('?ver=vencimientos abre la parte de los vencimientos', () => {
    expect(vistaDesdeParametro('vencimientos')).toBe('vencer')
  })

  it('?ver=mermas abre la parte de las mermas', () => {
    expect(vistaDesdeParametro('mermas')).toBe('merma')
  })

  it('acepta también el nombre del módulo en singular', () => {
    // Es lo primero que alguien escribe a mano, y equivocarse no puede costarle
    // la pantalla.
    expect(vistaDesdeParametro('merma')).toBe('merma')
  })

  it('las pestañas de siempre siguen teniendo su dirección', () => {
    expect(vistaDesdeParametro('para-reponer')).toBe('bajo')
    expect(vistaDesdeParametro('con-faltante')).toBe('negativo')
  })

  it('sin parámetro, o con uno que no existe, muestra el Stock de siempre', () => {
    expect(vistaDesdeParametro(null)).toBe('todos')
    expect(vistaDesdeParametro('')).toBe('todos')
    expect(vistaDesdeParametro('cualquier-cosa')).toBe('todos')
  })
})

/**
 * UNA PARTE, UNA SOLA DIRECCIÓN.
 *
 * El menú resalta comparando el texto que va después del `?`, así que dos
 * direcciones para la misma parte son un ítem encendido de más o de menos: con
 * `?ver=merma` la pantalla mostraba las mermas y el menú encendía Stock, y el
 * menú dejaba de decir dónde estás parado. El alias sigue sirviendo para
 * escribirlo a mano; lo que se hace es reescribir la dirección por la buena.
 */
describe('con qué dirección queda escrita cada parte', () => {
  it('el alias en singular termina en la dirección del ítem del menú', () => {
    expect(parametroCanonico(vistaDesdeParametro('merma'))).toBe('mermas')
  })

  it('la dirección buena se queda como está', () => {
    expect(parametroCanonico(vistaDesdeParametro('mermas'))).toBe('mermas')
    expect(parametroCanonico(vistaDesdeParametro('vencimientos'))).toBe('vencimientos')
    expect(parametroCanonico(vistaDesdeParametro('para-reponer'))).toBe('para-reponer')
  })

  it('el Stock de siempre no lleva parámetro', () => {
    expect(parametroCanonico('todos')).toBe(null)
    // Y una dirección inventada termina en `/inventario` pelado, sin arrastrar
    // un parámetro que no lleva a ningún lado.
    expect(parametroCanonico(vistaDesdeParametro('cualquier-cosa'))).toBe(null)
  })
})

/**
 * UNA PARTE APAGADA NO SE OFRECE.
 *
 * Con el módulo de merma apagado, `/inventario?ver=mermas` dibujaba el
 * encabezado "Mermas", su explicación, y abajo una tarjeta vacía: prometía una
 * sección que este negocio no tiene.
 */
describe('qué parte puede mostrar este negocio', () => {
  it('la merma es parte de Stock desde el 24-10-2026: se muestra sin interruptor aparte', () => {
    expect(vistaPermitida('merma', ['inventario'])).toBe('merma')
  })

  it('sin el módulo de vencimientos, los vencimientos también', () => {
    expect(vistaPermitida('vencer', ['inventario'])).toBe('todos')
  })

  it('con el módulo encendido se muestra la parte pedida', () => {
    expect(vistaPermitida('merma', ['inventario', 'merma'])).toBe('merma')
    expect(vistaPermitida('vencer', ['inventario', 'vencimientos'])).toBe('vencer')
  })

  it('las pestañas de siempre no dependen de ningún módulo', () => {
    // Son Stock mismo: quien entró a `/inventario` ya tiene stock.
    expect(vistaPermitida('bajo', [])).toBe('bajo')
    expect(vistaPermitida('negativo', [])).toBe('negativo')
    expect(vistaPermitida('todos', [])).toBe('todos')
  })

  it('mientras la configuración no llegó, no se filtra nada', () => {
    // Misma regla que `puedeVer`: mostrar Stock un instante y saltar a Mermas
    // cuando llega la respuesta se ve como que la pantalla se equivocó.
    expect(vistaPermitida('merma', undefined)).toBe('merma')
  })
})

/**
 * QUE SE NOTE QUE LLEGASTE.
 *
 * Stock arranca con cuatro tarjetas de resumen: en un notebook de 1366 x 650 la
 * parte que abre el menú queda abajo del pliegue y la persona ve el Stock de
 * siempre, creyendo que el menú no le hizo caso.
 */
describe('cuándo hay que llevar la sección a la vista', () => {
  it('al llegar desde el menú, una vez que la sección está dibujada', () => {
    expect(hayQueLlevarALaVista({ vista: 'merma', dibujada: true, yaLlevada: null })).toBe(true)
    expect(hayQueLlevarALaVista({ vista: 'vencer', dibujada: true, yaLlevada: null })).toBe(true)
  })

  it('no mientras los stocks no volvieron', () => {
    // Es lo que pasaba al entrar desde el menú: no había nodo al que ir, el
    // intento se perdía y como la parte no volvía a cambiar no se repetía nunca.
    expect(hayQueLlevarALaVista({ vista: 'merma', dibujada: false, yaLlevada: null })).toBe(false)
  })

  it('no dos veces por la misma llegada', () => {
    // Cada recarga de datos vuelve a pasar por acá, y saltar de nuevo mientras
    // la persona lee es peor que no saltar.
    expect(hayQueLlevarALaVista({ vista: 'merma', dibujada: true, yaLlevada: 'merma' })).toBe(false)
  })

  it('sí al cambiar de una parte del menú a la otra', () => {
    expect(hayQueLlevarALaVista({ vista: 'vencer', dibujada: true, yaLlevada: 'merma' })).toBe(true)
  })

  it('nunca en las pestañas de Stock', () => {
    // Cambiar de pestaña no es llegar: la persona ya está mirando ahí.
    expect(hayQueLlevarALaVista({ vista: 'todos', dibujada: true, yaLlevada: null })).toBe(false)
    expect(hayQueLlevarALaVista({ vista: 'bajo', dibujada: true, yaLlevada: null })).toBe(false)
    expect(hayQueLlevarALaVista({ vista: 'negativo', dibujada: true, yaLlevada: null })).toBe(false)
  })
})
