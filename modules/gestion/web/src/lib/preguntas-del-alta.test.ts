import { describe, expect, it } from 'vitest'
import type { PreguntasDelAlta } from '../api/config'
import {
  destinoAlEntrar,
  destinoDespuesDelSii,
  enPalabras,
  numeroDePregunta,
  pasoAnterior,
  pasosDelAlta,
  pasoSiguiente,
  respuestasMarcadas,
  respuestasParaMandar,
  resumenDelAlta,
  tipoPedido,
  tiposDelAlta,
} from './preguntas-del-alta'

/** Lo que manda el servidor, recortado a lo que se prueba. */
const DATOS: PreguntasDelAlta = {
  preguntas: [
    { clave: 'emite', texto: '¿Vas a emitir?', ayuda: null, modulos: ['fiscal', 'notas_credito'], soloSi: null, opciones: null },
    { clave: 'stock', texto: '¿Stock?', ayuda: null, modulos: ['inventario'], soloSi: null, opciones: null },
    { clave: 'vencimientos', texto: '¿Se vencen?', ayuda: null, modulos: ['vencimientos'], soloSi: 'stock', opciones: null },
    { clave: 'fiado', texto: '¿Fías?', ayuda: null, modulos: ['clientes', 'cuenta_corriente'], soloSi: null, opciones: null },
    { clave: 'envases', texto: '¿Envases?', ayuda: null, modulos: ['envases_retornables'], soloSi: null, opciones: null },
    { clave: 'pedidos', texto: '¿Pedidos?', ayuda: null, modulos: ['pedidos'], soloSi: null, opciones: null },
    {
      clave: 'variosLocales',
      texto: '¿Cuántos locales tienes?',
      ayuda: null,
      modulos: ['traspasos'],
      soloSi: null,
      opciones: { si: 'Más de uno', no: 'Uno' },
    },
  ],
  tipos: [
    {
      codigo: 'almacen',
      nombre: 'Almacén, minimarket o verdulería',
      rubro: 'almacen',
      marcadas: { emite: true, stock: true, vencimientos: true, fiado: true, envases: false, pedidos: false, variosLocales: false },
      noSePregunta: ['envases'],
    },
    {
      codigo: 'otro',
      nombre: 'Otro',
      rubro: 'almacen',
      marcadas: { emite: true, stock: false, vencimientos: false, fiado: false, envases: false, pedidos: false, variosLocales: false },
      noSePregunta: [],
    },
  ],
  siempre: ['ventas', 'dashboard', 'config', 'reportes', 'auditoria'],
  modulos: {
    ventas: { nombre: 'Ventas', requiere: [] },
    dashboard: { nombre: 'Resumen', requiere: [] },
    config: { nombre: 'Configuración', requiere: [] },
    reportes: { nombre: 'Reportes', requiere: ['ventas'] },
    auditoria: { nombre: 'Bitácora', requiere: [] },
    fiscal: { nombre: 'Boletas y facturas', requiere: ['ventas'] },
    notas_credito: { nombre: 'Notas de crédito y débito', requiere: ['ventas'] },
    inventario: { nombre: 'Stock', requiere: [] },
    vencimientos: { nombre: 'Vencimientos', requiere: ['inventario'] },
    clientes: { nombre: 'Clientes', requiere: [] },
    cuenta_corriente: { nombre: 'Fiado', requiere: ['clientes'] },
    envases_retornables: { nombre: 'Envases', requiere: ['ventas'] },
    pedidos: { nombre: 'Pedidos y reparto', requiere: ['ventas', 'clientes'] },
    traspasos: { nombre: 'Traspaso entre locales', requiere: ['inventario'] },
  },
  seEnciendenDespues: { fiscal: 'Se enciende cuando cargues tu certificado digital y tus folios, que es lo que sigue.' },
}

const almacen = DATOS.tipos[0]
const otro = DATOS.tipos[1]

describe('el recorrido de las preguntas', () => {
  it('empieza por el tipo de negocio y termina en cómo carga sus productos y el resumen', () => {
    const pasos = pasosDelAlta(DATOS, almacen, respuestasMarcadas(almacen))
    expect(pasos[0]).toBe('tipo')
    expect(pasos.slice(-2)).toEqual(['productos', 'resumen'])
  })

  it('no pregunta lo que su tipo casi nunca hace', () => {
    const pasos = pasosDelAlta(DATOS, almacen, respuestasMarcadas(almacen))
    expect(pasos).not.toContain('p:envases')
    expect(pasosDelAlta(DATOS, otro, respuestasMarcadas(otro))).toContain('p:envases')
  })

  it('sin stock no pregunta por los vencimientos', () => {
    const conStock = pasosDelAlta(DATOS, almacen, respuestasMarcadas(almacen))
    const sinStock = pasosDelAlta(DATOS, almacen, { ...respuestasMarcadas(almacen), stock: false })
    expect(conStock).toContain('p:vencimientos')
    expect(sinStock).not.toContain('p:vencimientos')
  })

  // El plan trae 1 local (08-11-2026): pedir más nombres era abrir locales que
  // chocan con el tope y se pierden en silencio.
  it('ya no pide los nombres de los locales, aunque diga que tiene más de uno', () => {
    const varios = { ...respuestasMarcadas(almacen), variosLocales: true }
    expect(pasosDelAlta(DATOS, almacen, varios)).toContain('p:variosLocales')
    expect(pasosDelAlta(DATOS, almacen, varios).slice(-2)).toEqual(['productos', 'resumen'])
    expect(pasosDelAlta(DATOS, almacen, varios)).not.toContain('locales')
  })

  it('"Atrás" desde el tipo vuelve a los datos, y se avanza en orden', () => {
    const pasos = pasosDelAlta(DATOS, almacen, respuestasMarcadas(almacen))
    expect(pasoAnterior(pasos, 'tipo')).toBeNull()
    expect(pasoSiguiente(pasos, 'tipo')).toBe('p:emite')
    expect(pasoAnterior(pasos, 'p:emite')).toBe('tipo')
    expect(pasoSiguiente(pasos, 'resumen')).toBe('resumen')
  })

  it('cuenta solo las preguntas', () => {
    const pasos = pasosDelAlta(DATOS, almacen, respuestasMarcadas(almacen))
    expect(numeroDePregunta(pasos, 'p:emite')).toEqual({ numero: 1, de: 6 })
  })

  it('sin las preguntas del servidor, igual se elige el tipo y se crea', () => {
    const tipos = tiposDelAlta(null)
    expect(tipos.map((t) => t.codigo)).toEqual(['almacen', 'botilleria', 'panaderia', 'distribuidora', 'otro'])
    expect(tipos.find((t) => t.codigo === 'otro')?.rubro).toBe('almacen')
    expect(pasosDelAlta(null, tipos[0], {})).toEqual(['tipo', 'productos', 'resumen'])
  })

  it('el tipo que llega de la vitrina, si existe, y los rubros de antes con su nombre de hoy', () => {
    const tipos = tiposDelAlta(null)
    expect(tipoPedido('botilleria', tipos)).toBe('botilleria')
    expect(tipoPedido('verduleria', tipos)).toBe('almacen')
    expect(tipoPedido('restaurant', tipos)).toBeNull()
    expect(tipoPedido(null, tipos)).toBeNull()
  })
})

describe('lo que se manda al crear', () => {
  it('manda Sí o No a todas, también a las que no se le hicieron', () => {
    const mandar = respuestasParaMandar(DATOS, almacen, { ...respuestasMarcadas(almacen), fiado: false })
    expect(Object.keys(mandar).sort()).toEqual(DATOS.preguntas.map((p) => p.clave).sort())
    expect(mandar.fiado).toBe(false)
    expect(mandar.envases).toBe(false)
  })

  it('la que depende de otra a la que dijo que No, va en No', () => {
    expect(respuestasParaMandar(DATOS, almacen, { ...respuestasMarcadas(almacen), stock: false }).vencimientos).toBe(false)
  })
})

describe('el resumen antes de crear', () => {
  it('todo lo que contestó con Sí se enciende, con lo que eso necesita', () => {
    const resumen = resumenDelAlta(DATOS, { ...respuestasMarcadas(almacen), pedidos: true })
    const encendidos = resumen.encendidos.map((m) => m.nombre)
    expect(encendidos).toEqual(expect.arrayContaining(['Stock', 'Clientes', 'Fiado', 'Vencimientos', 'Pedidos y reparto']))
  })

  it('los Pedidos traen los Clientes aunque no fíe, y lo que viene siempre va completo', () => {
    const resumen = resumenDelAlta(DATOS, { ...respuestasMarcadas(otro), pedidos: true })
    expect(resumen.encendidos.map((m) => m.clave)).toEqual(expect.arrayContaining(['pedidos', 'clientes']))
    expect(resumen.siempre.map((m) => m.nombre)).toEqual(['Ventas', 'Resumen', 'Configuración', 'Reportes', 'Bitácora'])
  })

  it('la emisión dice que se enciende al cargar el certificado y los folios', () => {
    const fiscal = resumenDelAlta(DATOS, respuestasMarcadas(almacen)).encendidos.find((m) => m.clave === 'fiscal')
    expect(fiscal?.nota).toContain('certificado')
  })
})

describe('después de crear', () => {
  it('el que emite pasa directo a la pestaña SII, y el del Excel a subirlo', () => {
    expect(destinoAlEntrar(true, 'yo')).toBe('/configuracion?alta=si#sii')
    expect(destinoAlEntrar(true, 'excel')).toBe('/configuracion?alta=excel#sii')
    expect(destinoAlEntrar(false, 'excel')).toBe('/productos?subir=1')
    expect(destinoAlEntrar(false, 'yo')).toBe('/')
  })

  it('si deja el SII para después, va a su Excel o al Resumen', () => {
    expect(destinoDespuesDelSii('excel')).toBe('/productos?subir=1')
    expect(destinoDespuesDelSii('si')).toBe('/')
  })
})

it('dice una lista como se dice', () => {
  expect(enPalabras(['Stock'])).toBe('Stock')
  expect(enPalabras(['Stock', 'Caja', 'Fiado'])).toBe('Stock, Caja y Fiado')
})
