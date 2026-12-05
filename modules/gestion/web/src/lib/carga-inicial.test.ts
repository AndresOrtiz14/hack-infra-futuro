import { describe, expect, it } from 'vitest'
import escribirExcel from 'write-excel-file/universal'
import {
  COLUMNAS_DEL_NOMBRE_DE_PRODUCTO,
  avisoDeCostosQueCambian,
  casillaDeLosCostos,
  FILAS_POR_PEDIDO,
  PLANTILLA_DE_CLIENTES,
  PLANTILLA_DE_PRODUCTOS,
  esFilaDeEjemplo,
  faltaLaColumna,
  filaDeCliente,
  filaDeProducto,
  montoEscrito,
  tasaEscrita,
  leerStock,
  mandarEnPartes,
  plantillaEnCsv,
  prepararFilas,
  revisar,
  type ResumenDeCarga,
} from './carga-inicial'
import { leerPlanilla } from './planilla'

describe('las plantillas', () => {
  it('la de productos trae la columna Stock, al lado de lo obligatorio', () => {
    expect(PLANTILLA_DE_PRODUCTOS.columnas.slice(0, 3).map((c) => c.titulo)).toEqual(['Producto', 'Precio', 'Stock'])
  })

  it('en CSV va con BOM, punto y coma y la coma decimal', () => {
    const csv = plantillaEnCsv(PLANTILLA_DE_PRODUCTOS)
    expect(csv.startsWith('\uFEFFProducto;Precio;Stock;Código')).toBe(true)
    expect(csv.split('\r\n')[2]).toBe('Pan amasado;2500;12,5;;1400;Panadería;;kg;19;;')
  })
})

describe('esFilaDeEjemplo', () => {
  it('reconoce las filas de ejemplo que el comerciante se olvidó de borrar', async () => {
    const leida = await leerPlanilla(new Blob([plantillaEnCsv(PLANTILLA_DE_CLIENTES)]))
    expect(leida.filas.every((f) => esFilaDeEjemplo(PLANTILLA_DE_CLIENTES, f.celdas))).toBe(true)
  })

  it('si le cambió algo, ya es suyo', async () => {
    const leida = await leerPlanilla(new Blob([plantillaEnCsv(PLANTILLA_DE_PRODUCTOS)]))
    const cambiada = { ...leida.filas[0].celdas, precio: '2190' }
    expect(esFilaDeEjemplo(PLANTILLA_DE_PRODUCTOS, cambiada)).toBe(false)
  })
})

describe('leerStock', () => {
  it('lee el número a la chilena, igual que el servidor lee el precio', () => {
    expect(leerStock('24')).toEqual({ valor: 24 })
    expect(leerStock('12,5')).toEqual({ valor: 12.5 })
    expect(leerStock('1.290')).toEqual({ valor: 1290 })
  })

  it('el punto decimal no se pierde: "12.5" es doce y medio, no ciento veinticinco', () => {
    // Revisión del 28-11 (#106): se borraban todos los puntos.
    expect(leerStock('12.5')).toEqual({ valor: 12.5 })
    expect(leerStock('0.125')).toEqual({ valor: 0.125 })
    expect(leerStock('1.250,5')).toEqual({ valor: 1250.5 })
    expect(leerStock('12.500')).toEqual({ valor: 12500 })
  })

  it('vacío es "no dijo": el producto se carga sin stock', () => {
    expect(leerStock('  ')).toEqual({})
  })

  it('lo que no es un número no se adivina', () => {
    expect(leerStock('doce')).toEqual({ problema: 'El stock "doce" no es un número.' })
    expect(leerStock('24 un').problema).toBeDefined()
    expect(leerStock('-3')).toEqual({ problema: 'El stock no puede ser negativo.' })
  })
})

describe('filaDeProducto', () => {
  it('manda el stock inicial como número y el resto como vino', () => {
    const { fila, problema } = filaDeProducto({
      producto: 'Pan amasado',
      precio: '2.500',
      stock: '12,5',
      codigodebarras: '780123',
      iva: '19%',
    })
    expect(problema).toBeUndefined()
    expect(fila).toMatchObject({ nombre: 'Pan amasado', precio: '2.500', codigo: '780123', tasaIva: '19', stockInicial: 12.5 })
  })

  it('sin stock no manda stockInicial (el servidor no toca nada)', () => {
    expect(filaDeProducto({ producto: 'Pan', precio: '2500' }).fila).not.toHaveProperty('stockInicial')
  })

  it('con solo producto y precio manda solo eso: lo vacío no viaja como texto vacío', () => {
    // Pasó contra el servidor de verdad: una planilla sin columna IVA mandaba
    // tasaIva: '' y el servidor la rechazaba como tasa inválida en TODAS las
    // filas, cuando la pantalla promete que con el producto y el precio alcanza.
    expect(filaDeProducto({ producto: 'Pan amasado', precio: '2500' }).fila).toEqual({
      nombre: 'Pan amasado',
      precio: '2500',
    })
    // Vacío no es lo mismo que cero: un stock 0 sí se manda.
    expect(filaDeProducto({ producto: 'Pan', precio: '2500', stock: '0' }).fila.stockInicial).toBe(0)
  })

  it('el SKU entra con cualquiera de sus nombres de columna', () => {
    expect(filaDeProducto({ producto: 'Cristal', precio: '1200', sku: 'CR-470' }).fila).toMatchObject({ sku: 'CR-470' })
    expect(filaDeProducto({ producto: 'Cristal', precio: '1200', codigointerno: 'CR-470' }).fila).toMatchObject({ sku: 'CR-470' })
  })

  it('una planilla con Producto, Precio, Stock y Código no manda ningún campo vacío', async () => {
    const leida = await leerPlanilla(new Blob(['Producto;Precio;Stock;Código\nPan amasado;2500;12,5;\nLeche;1290;;780123\n']))
    const { enviar, problemas } = prepararFilas(leida, PLANTILLA_DE_PRODUCTOS, filaDeProducto)
    expect(problemas).toEqual([])
    expect(enviar.map((e) => e.fila)).toEqual([
      { nombre: 'Pan amasado', precio: '2500', stockInicial: 12.5 },
      { nombre: 'Leche', precio: '1290', codigo: '780123' },
    ])
    expect(JSON.stringify(enviar.map((e) => e.fila))).not.toContain('""')
  })

  it('una celda de IVA con formato de porcentaje (0,19) es 19', () => {
    expect(filaDeProducto({ producto: 'Pan', iva: '0,19' }).fila.tasaIva).toBe('19')
  })

  it('con un stock que no se entiende, la fila no se manda y dice por qué', () => {
    expect(filaDeProducto({ producto: 'Queso', precio: '8990', stock: 'doce' })).toMatchObject({
      nombre: 'Queso',
      problema: 'El stock "doce" no es un número.',
    })
  })
})

describe('filaDeCliente', () => {
  it('con solo el nombre manda solo el nombre: lo vacío no viaja como texto vacío', () => {
    expect(filaDeCliente({ cliente: 'José Muñoz', rut: '', correo: '' }).fila).toEqual({ nombre: 'José Muñoz' })
  })

  it('entiende "Correo" y "Email" como la misma columna', () => {
    expect(filaDeCliente({ cliente: 'José', correo: 'jose@ejemplo.cl' }).fila.email).toBe('jose@ejemplo.cl')
    expect(filaDeCliente({ nombre: 'José', email: 'j@ejemplo.cl' }).fila).toMatchObject({ nombre: 'José', email: 'j@ejemplo.cl' })
  })
})

describe('de la planilla a la vista previa', () => {
  it('O7-CA1: tres productos, uno sin precio; se marcan los problemas y los otros dos van con su stock', async () => {
    const archivo = await escribirExcel([
      ['Producto', 'Precio', 'Stock'],
      ['Bebida cola 1,5 L', 1990, 24],
      ['Queso mantecoso', null, 5],
      ['Hallulla', 2200, 12.5],
    ]).toBlob()
    const leida = await leerPlanilla(archivo)
    const preparadas = prepararFilas(leida, PLANTILLA_DE_PRODUCTOS, filaDeProducto)

    // Lo que viaja: las tres (el precio lo valida el servidor), con su stock.
    expect(preparadas.enviar.map((e) => [e.numero, e.fila.stockInicial])).toEqual([
      [2, 24],
      [3, 5],
      [4, 12.5],
    ])

    // El servidor, simulando, rechaza la del medio.
    const simulado: ResumenDeCarga = {
      creados: 2,
      actualizados: 0,
      errores: 1,
      filas: [
        { fila: 1, resultado: 'creado', nombre: 'Bebida cola 1,5 L' },
        { fila: 2, resultado: 'error', nombre: 'Queso mantecoso', motivo: 'Falta el precio.' },
        { fila: 3, resultado: 'creado', nombre: 'Hallulla' },
      ],
    }
    const revision = revisar(preparadas, simulado)
    expect(revision.seCrean).toBe(2)
    // Con la fila de la HOJA (la 3), no la posición en lo enviado (la 2).
    expect(revision.problemas).toEqual([{ numero: 3, nombre: 'Queso mantecoso', motivo: 'Falta el precio.' }])
  })

  it('deja afuera los ejemplos de la plantilla y los cuenta', async () => {
    const csv = `${plantillaEnCsv(PLANTILLA_DE_PRODUCTOS)}\r\nLeche entera;1290;30;;;;;;;`
    const preparadas = prepararFilas(await leerPlanilla(new Blob([csv])), PLANTILLA_DE_PRODUCTOS, filaDeProducto)
    expect(preparadas.ejemplos).toBe(2)
    expect(preparadas.enviar).toEqual([expect.objectContaining({ numero: 4 })])
  })

  it('junta los problemas de acá y los del servidor, en el orden de la hoja', () => {
    const preparadas = {
      enviar: [
        { numero: 2, fila: {} },
        { numero: 5, fila: {} },
      ],
      problemas: [{ numero: 3, nombre: 'Queso', motivo: 'El stock "doce" no es un número.' }],
      ejemplos: 0,
    }
    const revision = revisar(preparadas, {
      creados: 0,
      actualizados: 1,
      errores: 1,
      filas: [
        { fila: 1, resultado: 'error', nombre: 'Pan', motivo: '"abc" no es un precio válido.' },
        { fila: 2, resultado: 'actualizado', nombre: 'Leche', aviso: 'el código 780 ya lo tiene "Yogur": no se agregó' },
      ],
    })
    expect(revision.problemas.map((p) => p.numero)).toEqual([2, 3])
    expect(revision.avisos).toEqual([
      { numero: 5, nombre: 'Leche', aviso: 'el código 780 ya lo tiene "Yogur": no se agregó' },
    ])
  })

  it('cuenta a cuántos de los que ya estaban les cambia el costo', () => {
    const preparadas = {
      enviar: [
        { numero: 2, fila: {} },
        { numero: 3, fila: {} },
        { numero: 4, fila: {} },
      ],
      problemas: [],
      ejemplos: 0,
    }
    const revision = revisar(preparadas, {
      creados: 1,
      actualizados: 2,
      errores: 0,
      filas: [
        {
          fila: 1,
          resultado: 'actualizado',
          nombre: 'Leche',
          aviso: 'el costo cambia de $850 a $800',
          costo: { antes: 850, despues: 800 },
        },
        { fila: 2, resultado: 'actualizado', nombre: 'Pan' },
        { fila: 3, resultado: 'creado', nombre: 'Yogur' },
      ],
    })
    expect(revision.cambianDeCosto).toBe(1)
    expect(revision.avisos).toEqual([{ numero: 2, nombre: 'Leche', aviso: 'el costo cambia de $850 a $800' }])
  })

  it('la casilla "Dejar los costos como están" cuenta solo a los que ya tenían costo, y parte marcada (#100)', () => {
    const preparadas = {
      enviar: [
        { numero: 2, fila: {} },
        { numero: 3, fila: {} },
      ],
      problemas: [],
      ejemplos: 0,
    }
    const revision = revisar(preparadas, {
      creados: 0,
      actualizados: 2,
      errores: 0,
      filas: [
        { fila: 1, resultado: 'actualizado', nombre: 'Leche', costo: { antes: 850, despues: 800 } },
        { fila: 2, resultado: 'actualizado', nombre: 'Yogur', costo: { antes: null, despues: 400 } },
      ],
    })
    const cosas = { singular: 'producto', plural: 'productos' }

    expect(revision.cambianDeCosto).toBe(2)
    expect(revision.cambianDeCostoQueYaTenian).toBe(1)
    expect(casillaDeLosCostos(revision, cosas)).toEqual({
      texto: 'Dejar los costos como están: no cambiar el costo del producto que ya tenía costo',
      marcadaAlEmpezar: true,
    })
    expect(casillaDeLosCostos({ cambianDeCostoQueYaTenian: 3 }, cosas)?.texto).toContain('de los 3 productos que ya tenían costo')
    // Si solo se ponen costos nuevos, no hay nada que dejar: no aparece.
    expect(casillaDeLosCostos({ cambianDeCostoQueYaTenian: 0 }, cosas)).toBeNull()
  })

  it('la vista previa dice cuántos costos cambian, y nada si no cambia ninguno', () => {
    const cosas = { singular: 'producto', plural: 'productos' }
    expect(avisoDeCostosQueCambian(0, cosas)).toBeNull()
    expect(avisoDeCostosQueCambian(1, cosas)).toMatch(/^Cambia el costo de 1 producto que ya tenías\./)
    expect(avisoDeCostosQueCambian(37, cosas)).toMatch(/^Cambia el costo de 37 productos que ya tenías\./)
    expect(avisoDeCostosQueCambian(37, cosas)).toContain('borra la columna Costo')
  })

  it('avisa si falta la columna del nombre', async () => {
    const leida = await leerPlanilla(new Blob(['Precio;Stock\n1990;4']))
    expect(faltaLaColumna(leida, COLUMNAS_DEL_NOMBRE_DE_PRODUCTO)).toBe(true)
  })
})

describe('mandarEnPartes', () => {
  it('parte un archivo grande en pedidos de a 2.000, uno detrás de otro, y numera desde el principio', async () => {
    const filas = Array.from({ length: FILAS_POR_PEDIDO + 3 }, (_, i) => i)
    let enVuelo = 0
    let maximoEnVuelo = 0
    const tamanos: number[] = []

    const junto = await mandarEnPartes(filas, async (parte) => {
      enVuelo++
      maximoEnVuelo = Math.max(maximoEnVuelo, enVuelo)
      tamanos.push(parte.length)
      await new Promise((r) => setTimeout(r, 1))
      enVuelo--
      return {
        creados: parte.length - 1,
        actualizados: 0,
        errores: 1,
        filas: [{ fila: 1, resultado: 'error', nombre: 'x', motivo: 'm' }],
      }
    })

    expect(tamanos).toEqual([FILAS_POR_PEDIDO, 3])
    expect(maximoEnVuelo).toBe(1)
    expect(junto.creados).toBe(FILAS_POR_PEDIDO + 1)
    // La primera fila de la segunda parte es la 2.001 del archivo.
    expect(junto.filas.map((f) => f.fila)).toEqual([1, FILAS_POR_PEDIDO + 1])
  })

  it('si una parte falla, el error sube tal cual: no reintenta', async () => {
    let llamadas = 0
    await expect(
      mandarEnPartes([1, 2], async () => {
        llamadas++
        throw new Error('se cayó')
      }),
    ).rejects.toThrow('se cayó')
    expect(llamadas).toBe(1)
  })
})

describe('los precios y el IVA como vienen de otros sistemas', () => {
  it('UN PRECIO CON PUNTO DECIMAL NO SE MULTIPLICA: "1990.00" viaja como 1990,00 y no como 199000', () => {
    const { fila } = filaDeProducto({ producto: 'Pan', precio: '1990.00', costo: '1200.5', preciomayorista: '$1800.00' })
    expect(fila).toMatchObject({ precio: '1990,00', costo: '1200,5', precioMayorista: '$1800,00' })
  })

  it('el punto de miles no se toca', () => {
    expect(montoEscrito('1.290')).toBe('1.290')
    expect(montoEscrito('12.990')).toBe('12.990')
    expect(montoEscrito('1.290.000')).toBe('1.290.000')
    expect(montoEscrito('1290,5')).toBe('1290,5')
    expect(montoEscrito('2500')).toBe('2500')
  })

  it('"EXENTO" EN LA COLUMNA IVA ES TASA 0, no una fila rechazada', () => {
    expect(filaDeProducto({ producto: 'Pan', precio: '1000', iva: 'Exento' }).fila).toMatchObject({ tasaIva: '0' })
    expect(tasaEscrita('exenta')).toBe('0')
    expect(tasaEscrita('No')).toBe('0')
    expect(tasaEscrita('0%')).toBe('0')
  })

  it('la tasa afecta se entiende escrita de varias formas', () => {
    expect(tasaEscrita('19%')).toBe('19')
    expect(tasaEscrita('0,19')).toBe('19')
    expect(tasaEscrita('Sí')).toBe('19')
    expect(tasaEscrita('Afecto')).toBe('19')
  })

  it('lo que no se reconoce pasa tal cual, para que el servidor diga qué fila y por qué', () => {
    expect(tasaEscrita('10')).toBe('10')
  })
})
