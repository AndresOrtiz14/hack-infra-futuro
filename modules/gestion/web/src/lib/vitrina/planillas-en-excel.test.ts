import { describe, expect, it } from 'vitest'
import escribirExcel from 'write-excel-file/node'
import leerExcel from 'read-excel-file/node'
import { LINEAS_PARA_IMPRIMIR, PLANILLAS_GRATIS, RENGLONES_DE_PRODUCTOS, type CodigoDePlanilla } from './planillas'
import {
  AMARILLO,
  BILLETES_Y_MONEDAS,
  OPCIONES_DEL_LIBRO,
  formulasDeLaPlanilla,
  hojasDeLaPlanilla,
  letra,
  type CeldaConDatos,
  type HojaDeExcel,
} from './planillas-en-excel'

/**
 * LAS PLANILLAS GRATIS POR DENTRO. Que se calculan bien se comprobó
 * abriéndolas en Numbers con datos de ejemplo (24-11-2026); acá se vigila lo
 * que hace que sigan calculando bien si alguien las cambia: que cada fórmula
 * apunte al renglón o a la columna que dice su nombre, y que se escriban en
 * la forma que leen los programas.
 */

const CODIGOS = Object.keys(PLANILLAS_GRATIS) as CodigoDePlanilla[]

const hoja = (codigo: CodigoDePlanilla, nombre: string): HojaDeExcel => {
  const encontrada = hojasDeLaPlanilla(codigo).find((h) => h.sheet === nombre)
  if (encontrada === undefined) throw new Error(`${codigo} no tiene la hoja ${nombre}`)
  return encontrada
}

const valor = (c: CeldaConDatos | null | undefined) => (c === null || c === undefined ? undefined : c.value)

/** El renglón (desde 1) cuya primera celda dice `etiqueta`. */
function renglonDe(h: HojaDeExcel, etiqueta: string): number {
  const i = h.data.findIndex((fila) => valor(fila[0]) === etiqueta)
  if (i === -1) throw new Error(`${h.sheet} no tiene el renglón "${etiqueta}"`)
  return i + 1
}

/** La columna cuyo encabezado es `titulo` (su letra y su número desde 1), y el renglón de los encabezados. */
function columnaDe(h: HojaDeExcel, titulo: string): { letra: string; numero: number; renglon: number } {
  for (const [i, fila] of h.data.entries()) {
    const j = fila.findIndex((c) => valor(c) === titulo && c?.fontWeight === 'bold')
    if (j !== -1) return { letra: letra(j + 1), numero: j + 1, renglon: i + 1 }
  }
  throw new Error(`${h.sheet} no tiene la columna "${titulo}"`)
}

/** La fórmula de una celda, o falla. */
function formulaEn(h: HojaDeExcel, renglon: number, columna: number): string {
  const c = h.data[renglon - 1]?.[columna - 1]
  if (c === null || c === undefined || c.type !== 'Formula') throw new Error(`${h.sheet}!${letra(columna)}${renglon} no es una fórmula`)
  return String(c.value)
}

describe('las planillas, como archivo', () => {
  for (const codigo of CODIGOS) {
    it(`${codigo}: se escribe como Excel y se vuelve a leer con sus hojas, en el orden de la página`, async () => {
      const archivo = await escribirExcel(hojasDeLaPlanilla(codigo), OPCIONES_DEL_LIBRO).toBuffer()
      // Un .xlsx es un zip: empieza con "PK".
      expect(archivo.subarray(0, 2).toString()).toBe('PK')
      const leidas = await leerExcel(archivo)
      expect(leidas.map((h) => h.sheet)).toEqual(PLANILLAS_GRATIS[codigo].hojas)
      // El título de la primera hoja, tal cual.
      expect(leidas[0].data[0][0]).toEqual(expect.any(String))
    })
  }

  it('ninguna pesa más de 400 KB: se bajan también con el plan de datos del celular', async () => {
    for (const codigo of CODIGOS) {
      const archivo = await escribirExcel(hojasDeLaPlanilla(codigo), OPCIONES_DEL_LIBRO).toBuffer()
      expect(archivo.length, codigo).toBeLessThan(400_000)
    }
  })
})

describe('las fórmulas', () => {
  it('van sin "=" adelante: con él, Numbers las deja vacías', () => {
    for (const codigo of CODIGOS) {
      const formulas = formulasDeLaPlanilla(hojasDeLaPlanilla(codigo))
      expect(formulas.length, codigo).toBeGreaterThan(0)
      expect(formulas.filter((f) => f.startsWith('=')), codigo).toEqual([])
    }
  })

  it('solo nombran hojas de la misma planilla, entre comillas', () => {
    for (const codigo of CODIGOS) {
      for (const f of formulasDeLaPlanilla(hojasDeLaPlanilla(codigo))) {
        for (const [, nombre] of f.matchAll(/'([^']+)'!/g)) expect(PLANILLAS_GRATIS[codigo].hojas, f).toContain(nombre)
        // Una hoja sin comillas se rompe si su nombre lleva espacio o tilde.
        expect(f, f).not.toMatch(/(?<!')\b[A-Za-zÁÉÍÓÚáéíóúñ]+!/)
      }
    }
  })

  it('usan solo funciones que andan igual en Excel, Google Sheets y Numbers', () => {
    const PERMITIDAS = new Set(['IF', 'AND', 'OR', 'SUM', 'SUMIF', 'COUNT', 'COUNTIF', 'VLOOKUP', 'IFERROR'])
    for (const codigo of CODIGOS) {
      for (const f of formulasDeLaPlanilla(hojasDeLaPlanilla(codigo))) {
        for (const [, funcion] of f.matchAll(/([A-Z]+)\(/g)) expect(PERMITIDAS, `${codigo}: ${f}`).toContain(funcion)
      }
    }
  })
})

describe('el cuadre de caja', () => {
  const dia = hoja('cuadre-de-caja', 'Cuadre del día')
  const B = (etiqueta: string) => `B${renglonDe(dia, etiqueta)}`

  it('lo esperado es el fondo, más las ventas y las otras entradas, menos las salidas', () => {
    expect(formulaEn(dia, renglonDe(dia, 'Efectivo esperado'), 2)).toContain(
      `${B('Fondo con que abriste')}+${B('Ventas en efectivo')}+${B('Otras entradas de efectivo')}-${B('Salidas de efectivo')}`,
    )
  })

  it('cuenta los billetes y monedas que circulan en Chile, sin las monedas de 1 y 5', () => {
    const primera = renglonDe(dia, 'Billete o moneda') + 1
    const contadas = dia.data.slice(primera - 1, primera - 1 + BILLETES_Y_MONEDAS.length).map((f) => valor(f[0]))
    expect(contadas).toEqual([20000, 10000, 5000, 2000, 1000, 500, 100, 50, 10])
    for (let i = 0; i < BILLETES_Y_MONEDAS.length; i++) {
      const r = primera + i
      expect(formulaEn(dia, r, 3)).toBe(`IF(B${r}="","",A${r}*B${r})`)
    }
    expect(formulaEn(dia, renglonDe(dia, 'Efectivo contado'), 3)).toContain(`SUM(C${primera}:C${primera + BILLETES_Y_MONEDAS.length - 1})`)
  })

  it('la diferencia es lo contado menos lo esperado, y negativa dice Faltó', () => {
    const contado = `C${renglonDe(dia, 'Efectivo contado')}`
    const esperado = B('Efectivo esperado')
    expect(formulaEn(dia, renglonDe(dia, 'Diferencia'), 2)).toContain(`${contado}-${esperado}`)
    const resultado = formulaEn(dia, renglonDe(dia, 'Resultado'), 2)
    expect(resultado).toContain(`${B('Diferencia')}<0,"Faltó","Sobró"`)
    expect(resultado).toContain(`${B('Diferencia')}=0,"Cuadró"`)
  })

  it('lo que se retira es lo contado menos lo que queda para mañana', () => {
    expect(formulaEn(dia, renglonDe(dia, 'Retiras del cajón'), 2)).toContain(`C${renglonDe(dia, 'Efectivo contado')}-${B('Dejas en el cajón para mañana')}`)
  })

  it('el mes trae un renglón por día, del 1 al 31, y en cada uno lo esperado y la diferencia', () => {
    const mes = hoja('cuadre-de-caja', 'El mes')
    const { renglon } = columnaDe(mes, 'Día')
    const dias = mes.data.slice(renglon, renglon + 31).map((f) => valor(f[0]))
    expect(dias).toEqual(Array.from({ length: 31 }, (_, i) => i + 1))
    const [esperado, contado, diferencia] = ['Efectivo esperado', 'Efectivo contado', 'Diferencia'].map((t) => columnaDe(mes, t).letra)
    const r = renglon + 1
    expect(formulaEn(mes, r, 8)).toBe(`IF(OR(${esperado}${r}="",${contado}${r}=""),"",${contado}${r}-${esperado}${r})`)
    expect(diferencia).toBe('H')
  })
})

describe('el inventario', () => {
  const productos = hoja('inventario', 'Productos')

  it('el stock actual es el inicial, más las entradas, menos las salidas, y bajo el mínimo dice Reponer', () => {
    const c = (t: string) => columnaDe(productos, t).letra
    const r = columnaDe(productos, 'Stock actual').renglon + 1
    const columna = (t: string) => columnaDe(productos, t).numero
    expect(formulaEn(productos, r, columna('Stock actual'))).toBe(`IF(${c('Producto')}${r}="","",SUM(${c('Stock inicial')}${r},${c('Entradas')}${r})-SUM(${c('Salidas')}${r}))`)
    expect(formulaEn(productos, r, columna('Reponer'))).toContain(`IF(${c('Stock actual')}${r}<=${c('Stock mínimo')}${r},"Reponer","")`)
    expect(formulaEn(productos, r, columna('Plata en el estante'))).toContain(`${c('Costo')}${r}*${c('Stock actual')}${r}`)
  })

  it('las entradas y salidas salen de Movimientos, por código', () => {
    const mov = hoja('inventario', 'Movimientos')
    const m = (t: string) => columnaDe(mov, t).letra
    const r = columnaDe(productos, 'Entradas').renglon + 1
    const entradas = formulaEn(productos, r, columnaDe(productos, 'Entradas').numero)
    expect(entradas).toContain(`SUMIF('Movimientos'!$${m('Código')}:$${m('Código')},A${r},'Movimientos'!$${m('Entra')}:$${m('Entra')})`)
  })

  it('el código va como texto, para que el de barras no salga como 7,8E+12', () => {
    const r = columnaDe(productos, 'Código').renglon + 1
    expect(productos.data[r - 1][0]).toMatchObject({ value: '7801234567890', format: '@', type: String })
    expect(productos.data[r + 10][0]).toMatchObject({ format: '@', type: String, backgroundColor: AMARILLO })
  })

  it(`trae renglones para ${RENGLONES_DE_PRODUCTOS} productos, y el conteo los mismos, renglón por renglón`, () => {
    const conteo = hoja('inventario', 'Conteo')
    const r = columnaDe(productos, 'Código').renglon + 1
    expect(columnaDe(conteo, 'Código').renglon + 1).toBe(r)
    expect(productos.data.filter((f) => f[10]?.type === 'Formula')).toHaveLength(RENGLONES_DE_PRODUCTOS)
    expect(formulaEn(conteo, r + 100, 3)).toBe(`IF('Productos'!$B${r + 100}="","",'Productos'!K${r + 100})`)
  })
})

describe('el cuaderno de fiados', () => {
  it(`la hoja para imprimir trae ${LINEAS_PARA_IMPRIMIR} líneas, y lo que debe es lo fiado menos lo abonado hasta esa línea`, () => {
    const papel = hoja('fiado', 'Para imprimir')
    const encabezado = renglonDe(papel, 'Fecha')
    const primera = encabezado + 1
    const lineas = papel.data.slice(encabezado).filter((f) => f[4]?.type === 'Formula')
    expect(lineas).toHaveLength(LINEAS_PARA_IMPRIMIR)
    expect(formulaEn(papel, primera + 2, 5)).toBe(`IF(AND(C${primera + 2}="",D${primera + 2}=""),"",SUM(C$${primera}:C${primera + 2})-SUM(D$${primera}:D${primera + 2}))`)
    // Para imprimir: sin el amarillo de lo que se escribe, y sin la cuadrícula de la pantalla.
    expect(papel.showGridLines).toBe(false)
    expect(papel.data.flat().some((c) => c?.backgroundColor === AMARILLO)).toBe(false)
  })

  it('en Clientes, lo que debe sale de Movimientos y pasar el tope se avisa', () => {
    const clientes = hoja('fiado', 'Clientes')
    const r = columnaDe(clientes, 'Cliente').renglon + 1
    expect(formulaEn(clientes, r, 4)).toBe(`IF(A${r}="","",SUMIF('Movimientos'!$B:$B,A${r},'Movimientos'!$D:$D))`)
    expect(formulaEn(clientes, r, 5)).toBe(`IF(A${r}="","",SUMIF('Movimientos'!$B:$B,A${r},'Movimientos'!$E:$E))`)
    expect(formulaEn(clientes, r, 8)).toContain('"Pasó el tope"')
    const mov = hoja('fiado', 'Movimientos')
    expect(columnaDe(mov, 'Cliente').letra).toBe('B')
    expect(columnaDe(mov, 'Fiado').letra).toBe('D')
    expect(columnaDe(mov, 'Abonó').letra).toBe('E')
  })
})
