import { describe, expect, it } from 'vitest'
import type { Venta } from '../api/ventas'
import { ventasDelPeriodoElegido } from './ventas-del-periodo'

const UNA = { id: 'v1' } as Venta

describe('las ventas del período elegido', () => {
  it('sin nada cargado todavía, no hay', () => {
    expect(ventasDelPeriodoElegido(null, 'semana')).toBeNull()
  })

  it('las de otro período no sirven para el gráfico: se espera a las nuevas', () => {
    // Recién tocado "Año", en pantalla siguen las de la semana.
    expect(ventasDelPeriodoElegido({ periodo: 'semana', ventas: [UNA] }, 'anual')).toBeNull()
  })

  it('las del período elegido, sí, aunque estén vacías', () => {
    expect(ventasDelPeriodoElegido({ periodo: 'anual', ventas: [UNA] }, 'anual')).toEqual([UNA])
    expect(ventasDelPeriodoElegido({ periodo: 'mes', ventas: [] }, 'mes')).toEqual([])
  })
})

/**
 * EL RESUMEN NO VUELVE ENTERO A "CARGANDO" AL CAMBIAR DE PERÍODO.
 *
 * Se prueba leyendo el código (como `letra-de-la-cuenta.test.ts`), porque acá
 * no se montan pantallas: no mide la pantalla, mide la regla. Sin
 * `mantenerAlCambiar`, `useFetch` vacía los datos al cambiar el período, el
 * `loading` de la primera carga vuelve a ser verdad y el Resumen se reinicia.
 */
const FUENTES = import.meta.glob<string>(['/src/pages/Dashboard.tsx', '/src/lib/useFetch.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
})

describe('cambiar de período en el Resumen', () => {
  it('deja las ventas de antes mientras llegan las nuevas', () => {
    expect(FUENTES['/src/pages/Dashboard.tsx']).toContain('{ mantenerAlCambiar: true }')
    expect(FUENTES['/src/lib/useFetch.ts']).toContain('buscar(!mantenerAlCambiar)')
  })

  it('el gráfico y Lo más vendido esperan a las del período elegido', () => {
    expect(FUENTES['/src/pages/Dashboard.tsx']).toContain('ventasDelPeriodoElegido(ventasQ.data, periodo)')
  })
})
