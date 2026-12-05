import { describe, expect, it } from 'vitest'
import {
  diferenciaAlAbrirEnPalabras,
  esLaPrimeraApertura,
  fichaDeCaja,
  lineaDelPapelAlAbrir,
  mensajeAlAbrir,
  preguntarSiEsLaPrimeraApertura,
} from './diferencia-al-abrir'

describe('el aviso al abrir dice la diferencia', () => {
  it('contó $78.860 con $80.000 anotados: dice que faltaban $1.140, en rojo', () => {
    expect(mensajeAlAbrir({ contado: 78860, anotado: 80000, saldoAlAbrir: 78860 })).toEqual({
      texto: 'Caja abierta con $78.860. Había $1.140 menos que lo anotado al cerrar la vez anterior: queda en el cierre de hoy para revisarlo.',
      tono: 'error',
    })
  })

  it('con más plata que la anotada también lo dice', () => {
    expect(mensajeAlAbrir({ contado: 21000, anotado: 20000, saldoAlAbrir: 21000 }).texto).toMatch(/Había \$1\.000 más/)
  })

  it('con lo anotado, abre en verde y sin más', () => {
    expect(mensajeAlAbrir({ contado: 20000, anotado: 20000, saldoAlAbrir: 20000 })).toEqual({
      texto: 'Caja abierta con $20.000 en el cajón.',
      tono: 'ok',
    })
  })

  // Revisión del 28-11 (hallazgo 8): el negocio nuevo abría en rojo con
  // "había $20.000 más que lo anotado" sin haber cerrado nunca.
  it('la primera vez que se abre la caja no compara: no hubo un cierre antes', () => {
    expect(mensajeAlAbrir({ contado: 20000, anotado: 0, saldoAlAbrir: 20000, primeraVez: true })).toEqual({
      texto: 'Caja abierta con $20.000 en el cajón.',
      tono: 'ok',
    })
  })

  it('la primera vez es cuando la caja no tiene ningún cierre; sin la lista, no se sabe', () => {
    expect(esLaPrimeraApertura([])).toBe(true)
    expect(esLaPrimeraApertura([{ estado: 'reemplazado' }])).toBe(false)
    expect(esLaPrimeraApertura(null)).toBe(false)
    expect(esLaPrimeraApertura(undefined)).toBe(false)
  })

  // Revisión del 30-11, junto al hallazgo B: la ventana de Vender no le pasaba
  // primeraVez al aviso, y el negocio nuevo abría desde ahí en rojo.
  it('desde Vender se le pregunta al servidor antes de abrir; si no contesta, se compara como siempre', async () => {
    const pedidos: [string, number][] = []
    const sinCierres = async (cuentaId: string, limite: number) => {
      pedidos.push([cuentaId, limite])
      return []
    }
    expect(await preguntarSiEsLaPrimeraApertura(sinCierres, 'caja-1')).toBe(true)
    expect(pedidos).toEqual([['caja-1', 1]])
    expect(await preguntarSiEsLaPrimeraApertura(async () => [{ estado: 'cerrado' }], 'caja-1')).toBe(false)
    expect(
      await preguntarSiEsLaPrimeraApertura(async () => {
        throw new Error('sin señal')
      }, 'caja-1'),
    ).toBe(false)
  })

  // Hallazgo B de la revisión del 30-11 (decisión 4): a ciegas, el aviso de
  // recién abierto no sopla lo que había anotado.
  it('a ciegas no dice cuánto faltaba ni cuánto sobraba: abre en verde con lo contado', () => {
    expect(mensajeAlAbrir({ contado: 78860, anotado: 80000, saldoAlAbrir: 78860, aCiegas: true })).toEqual({
      texto: 'Caja abierta con $78.860 en el cajón.',
      tono: 'ok',
    })
  })

  it('a ciegas, si el servidor abrió con otro monto, avisa sin decir cuál', () => {
    const aviso = mensajeAlAbrir({ contado: 20000, anotado: 25000, saldoAlAbrir: 25000, aCiegas: true })
    expect(aviso.tono).toBe('error')
    expect(aviso.texto).toContain('$20.000')
    expect(aviso.texto).not.toContain('$25.000')
  })

  it('si el servidor abrió con otro monto, eso manda', () => {
    expect(mensajeAlAbrir({ contado: 20000, anotado: 25000, saldoAlAbrir: 25000 }).texto).toMatch(/^La caja abrió con \$25\.000 y contaste \$20\.000/)
  })
})

describe('la diferencia al abrir en el turno y en el papel', () => {
  it('en palabras, con signo', () => {
    expect(diferenciaAlAbrirEnPalabras(-34280)).toBe('había $34.280 menos que lo anotado')
    expect(diferenciaAlAbrirEnPalabras(500)).toBe('había $500 más que lo anotado')
    expect(diferenciaAlAbrirEnPalabras(0)).toBeNull()
    // Un servidor que todavía no manda el dato.
    expect(diferenciaAlAbrirEnPalabras(undefined)).toBeNull()
  })

  it('en el papel del cierre', () => {
    expect(lineaDelPapelAlAbrir(-1140)).toEqual({ izq: 'Faltó al abrir', der: '$1.140' })
    expect(lineaDelPapelAlAbrir(2000)).toEqual({ izq: 'Sobró al abrir', der: '$2.000' })
    expect(lineaDelPapelAlAbrir(0)).toBeNull()
  })
})

describe('la ficha de caja del Resumen', () => {
  it('con la caja cerrada no muestra como en caja lo que nadie contó: muestra lo contado al cerrar', () => {
    // Anotado $95.000 porque de noche entraron $15.000 que nadie contó.
    expect(fichaDeCaja({ cajas: [{ saldo: 95000 }], turno: { abierta: false, contadoAlCerrar: 80000 } })).toEqual({
      titulo: 'Caja cerrada',
      monto: '$80.000',
      detalle: 'lo contado al cerrar',
    })
  })

  it('con la caja abierta muestra lo que debería haber en el cajón', () => {
    expect(fichaDeCaja({ cajas: [{ saldo: 95000 }], turno: { abierta: true, enCajon: 82000 } })).toEqual({
      titulo: 'En el cajón debería haber',
      monto: '$82.000',
      detalle: 'caja abierta',
    })
  })

  it('cerrada y sin cierre anterior, no inventa un monto', () => {
    expect(fichaDeCaja({ cajas: [{ saldo: 5000 }], turno: { abierta: false, contadoAlCerrar: null } }).monto).toBe('Sin contar')
  })

  it('mientras pregunta por el turno no muestra el saldo sin contar', () => {
    expect(fichaDeCaja({ cajas: [{ saldo: 95000 }], turno: 'consultando' }).monto).toBe('')
  })

  it('sin saber del turno, suma las cajas y cuenta cajas, no cuentas', () => {
    expect(fichaDeCaja({ cajas: [{ saldo: 1000 }], turno: null })).toEqual({ titulo: 'Saldo en caja', monto: '$1.000', detalle: '1 caja' })
    expect(fichaDeCaja({ cajas: [{ saldo: 1000 }, { saldo: 2000 }], turno: null }).detalle).toBe('2 cajas')
  })
})
