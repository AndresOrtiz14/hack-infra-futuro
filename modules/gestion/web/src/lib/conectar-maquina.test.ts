import { describe, expect, it } from 'vitest'
import { conDetalle } from '../api/error-con-detalle'
import { ErrorDelSistemaError, mensajeDeRespuesta, RespuestaConError, SinConexionError } from '../api/errores'
import type { ConexionDeMaquinas, Maquina, ProveedorParaConectar } from '../api/maquinas'
import {
  avisoTributario,
  comoQuedoConectada,
  detalleDeLaConexion,
  DONDE_SACAR_LA_CREDENCIAL,
  formasDeConectar,
  LA_CREDENCIAL_NO_SE_RENUEVA,
  lecturaDelErrorDeLaCredencial,
  limpiarCredencial,
  loQueFaltaParaLaCredencial,
  NOMBRE_DE_LA_FORMA,
  pasoAlVolverAConectar,
  problemaDeLaCredencial,
  textoDeVolverAConectar,
  busquedaSinLaVuelta,
  cambiosDeLaMaquina,
  claveDeEsteEquipo,
  direccionDeMercadoPago,
  ESPERA_MAXIMA_SEGUNDOS,
  estadoDeLaConexion,
  estadoDeLaMaquina,
  lecturaDeLaPrueba,
  lecturaDelCobroDePrueba,
  lecturaDelErrorDeMercadoPago,
  limpiarApiKey,
  limpiarSerie,
  llegoALaMaquina,
  localPorDefecto,
  loQueFaltaParaGuardar,
  maquinaDeEsteEquipo,
  mensajeDelError,
  nombreDelModelo,
  nombreSugerido,
  numeroDelPaso,
  olvidarEnEsteEquipo,
  OPCIONES_DE_MAQUINA,
  opcionesQueSeOfrecen,
  ordenarMaquinas,
  pasoAlElegir,
  pasoAlVolverDeMercadoPago,
  pasoAnterior,
  problemaDeLaSerie,
  QUE_REVISAR,
  seEstaHabilitando,
  TEXTO_SE_ESTA_HABILITANDO,
  textoAlDesconectar,
  textoDeCuantas,
  usarEnEsteEquipo,
  vueltaDeMercadoPago,
  esLaDireccionInvalida,
  limpiarDireccion,
  nombreDelProveedor,
  problemaDeLaDireccion,
  puertoPorDefecto,
  queHacerConElAgente,
  textoDeLaDireccion,
  type LecturaDeLaPrueba,
  type PasoDelAsistente,
} from './conectar-maquina'
import { pestanaDeLaDireccion } from './pestana-de-la-direccion'

function conexion(cambios: Partial<ConexionDeMaquinas> = {}): ConexionDeMaquinas {
  return {
    id: 'c-mp',
    proveedor: 'mercadopago',
    estado: 'conectada',
    cuenta: 'almacen@correo.cl',
    creadaEl: '2026-09-16T12:00:00.000Z',
    ...cambios,
  }
}

function maquina(cambios: Partial<Maquina> = {}): Maquina {
  return {
    id: 'm1',
    nombre: 'Caja 1',
    proveedor: 'mercadopago',
    serial: 'N950NCB801293324',
    conexionId: 'c-mp',
    sucursalId: 's1',
    cuentaId: 'cu1',
    activa: true,
    ...cambios,
  }
}

const MP = conexion()
const TUU = conexion({ id: 'c-tuu', proveedor: 'tuu', cuenta: null })

describe('¿qué máquina tienes?', () => {
  it('las cuatro se conectan: Getnet y Transbank por el agente del computador de la caja', () => {
    const conectables = OPCIONES_DE_MAQUINA.filter((o) => o.conectable).map((o) => o.marca)
    expect(conectables).toEqual(['mercadopago', 'tuu', 'getnet', 'transbank'])
    const descripcion = (marca: string) => OPCIONES_DE_MAQUINA.find((o) => o.marca === marca)?.descripcion ?? ''
    expect(descripcion('getnet')).toMatch(/wifi del local/)
    expect(descripcion('transbank')).toMatch(/POS Integrado/)
    for (const o of OPCIONES_DE_MAQUINA) expect(o.descripcion.length).toBeGreaterThan(20)
  })

  it('para conectar una nueva no se ofrecen Getnet ni Transbank, hasta probarlos con una máquina real (#22)', () => {
    expect(opcionesQueSeOfrecen().map((o) => o.marca)).toEqual(['mercadopago', 'tuu'])
  })

  it('ningún texto de las tarjetas lleva guiones ni rayas', () => {
    for (const o of OPCIONES_DE_MAQUINA) {
      expect(`${o.nombre} ${o.descripcion}`).not.toMatch(/[-–—]/)
    }
  })
})

describe('en qué paso está', () => {
  it('Mercado Pago sin conectar pide la cuenta; ya conectada va directo a elegir la máquina', () => {
    expect(pasoAlElegir('mercadopago', [])).toEqual({ paso: 'mp-cuenta', motivo: 'nueva' })
    expect(pasoAlElegir('mercadopago', [MP])).toEqual({ paso: 'mp-maquina', conexionId: 'c-mp' })
  })

  it('Mercado Pago vencida vuelve a pedir la cuenta, y lo dice', () => {
    expect(pasoAlElegir('mercadopago', [conexion({ estado: 'vencida' })])).toEqual({
      paso: 'mp-cuenta',
      motivo: 'vencida',
    })
  })

  it('TUU SIN API KEY: el primer paso pide pegarla', () => {
    expect(pasoAlElegir('tuu', [])).toEqual({ paso: 'tuu-espacio', conexionId: null, claveMala: false })
    // La conexión de Mercado Pago no le sirve a TUU.
    expect(pasoAlElegir('tuu', [MP])).toEqual({ paso: 'tuu-espacio', conexionId: null, claveMala: false })
  })

  it('TUU con la API key ya guardada no la vuelve a pedir: es una por negocio', () => {
    expect(pasoAlElegir('tuu', [MP, TUU])).toEqual({ paso: 'tuu-espacio', conexionId: 'c-tuu', claveMala: false })
  })

  it('TUU con una API key que dejó de servir la pide de nuevo, avisando', () => {
    expect(pasoAlElegir('tuu', [conexion({ ...TUU, estado: 'con_error' })])).toEqual({
      paso: 'tuu-espacio',
      conexionId: null,
      claveMala: true,
    })
  })

  it('con dos conexiones del mismo proveedor usa la más nueva', () => {
    const vieja = conexion({ id: 'vieja', creadaEl: '2026-01-01T00:00:00.000Z' })
    const nueva = conexion({ id: 'nueva', creadaEl: '2026-09-01T00:00:00.000Z' })
    expect(pasoAlElegir('mercadopago', [vieja, nueva])).toEqual({ paso: 'mp-maquina', conexionId: 'nueva' })
  })

  it('el número de arriba: elegir es 1, conectar es 2, probar y terminar son 3', () => {
    const maquinaEnPrueba = { id: 'm1', nombre: 'Caja 1', proveedor: 'tuu' as const, sucursalId: 's1' }
    const casos: [PasoDelAsistente, 1 | 2 | 3][] = [
      [{ paso: 'elegir' }, 1],
      [{ paso: 'mp-cuenta', motivo: 'nueva' }, 2],
      [{ paso: 'mp-maquina', conexionId: 'c' }, 2],
      [{ paso: 'tuu-espacio', conexionId: null, claveMala: false }, 2],
      [{ paso: 'tuu-maquina', conexionId: 'c' }, 2],
      [{ paso: 'probar', maquina: maquinaEnPrueba, desdeLaLista: false }, 3],
      [{ paso: 'lista', maquina: maquinaEnPrueba }, 3],
    ]
    for (const [paso, numero] of casos) expect(numeroDelPaso(paso)).toBe(numero)
  })

  it('volver: de la máquina de TUU al espacio de trabajo sin volver a pedir la clave, y desde la prueba se cierra', () => {
    expect(pasoAnterior({ paso: 'tuu-maquina', conexionId: 'c-tuu' })).toEqual({
      paso: 'tuu-espacio',
      conexionId: 'c-tuu',
      claveMala: false,
    })
    expect(pasoAnterior({ paso: 'mp-maquina', conexionId: 'c-mp' })).toEqual({ paso: 'elegir' })
    expect(pasoAnterior({ paso: 'elegir' })).toBeNull()
    // La máquina ya quedó guardada: volver a "elegir" invitaría a guardarla dos veces.
    const guardada = { id: 'm1', nombre: 'Caja 1', proveedor: 'mercadopago' as const, sucursalId: 's1' }
    expect(pasoAnterior({ paso: 'probar', maquina: guardada, desdeLaLista: false })).toBeNull()
  })
})

describe('la vuelta de Mercado Pago', () => {
  it('la dirección de vuelta abre la pestaña Máquinas', () => {
    const pestanas = ['negocio', 'modulos', 'plan', 'sii', 'apariencia', 'maquinas'] as const
    expect(pestanaDeLaDireccion('', '?pestana=maquinas&conexion=ok', pestanas, 'negocio')).toBe('maquinas')
  })

  it('lee ok, error, o nada', () => {
    expect(vueltaDeMercadoPago('?pestana=maquinas&conexion=ok')).toBe('ok')
    expect(vueltaDeMercadoPago('?pestana=maquinas&conexion=error')).toBe('error')
    expect(vueltaDeMercadoPago('?pestana=maquinas')).toBeNull()
    expect(vueltaDeMercadoPago('')).toBeNull()
    expect(vueltaDeMercadoPago('?conexion=cualquiera')).toBeNull()
  })

  it('CON OK sigue en elegir la máquina de su cuenta', () => {
    expect(pasoAlVolverDeMercadoPago('ok', [MP])).toEqual({ paso: 'mp-maquina', conexionId: 'c-mp' })
  })

  it('CON ERROR vuelve al botón y dice que no se completó', () => {
    expect(pasoAlVolverDeMercadoPago('error', [])).toEqual({ paso: 'mp-cuenta', motivo: 'volvio-con-error' })
    // Aunque ya hubiera una conexión de antes: el intento de ahora no resultó.
    expect(pasoAlVolverDeMercadoPago('error', [MP])).toEqual({ paso: 'mp-cuenta', motivo: 'volvio-con-error' })
  })

  it('un ok sin cuenta conectada no se le cree a la dirección', () => {
    expect(pasoAlVolverDeMercadoPago('ok', [])).toEqual({ paso: 'mp-cuenta', motivo: 'volvio-con-error' })
    expect(pasoAlVolverDeMercadoPago('ok', [conexion({ estado: 'con_error' })])).toEqual({
      paso: 'mp-cuenta',
      motivo: 'volvio-con-error',
    })
  })

  it('se limpia la dirección para que recargar no repita la vuelta, y la pestaña se queda', () => {
    expect(busquedaSinLaVuelta('?pestana=maquinas&conexion=ok')).toBe('?pestana=maquinas')
    expect(busquedaSinLaVuelta('?conexion=error')).toBe('')
  })

  it('solo se va a una dirección de verdad', () => {
    expect(direccionDeMercadoPago({ url: 'https://auth.mercadopago.cl/authorization?client_id=1' })).toBe(
      'https://auth.mercadopago.cl/authorization?client_id=1',
    )
    expect(direccionDeMercadoPago({ url: '' })).toBeNull()
    expect(direccionDeMercadoPago({ url: 'javascript:alert(1)' })).toBeNull()
    expect(direccionDeMercadoPago({})).toBeNull()
    expect(direccionDeMercadoPago(undefined)).toBeNull()
  })
})

describe('los datos de la máquina', () => {
  it('sugiere Caja 1, y si ya está, la siguiente libre', () => {
    expect(nombreSugerido([])).toBe('Caja 1')
    expect(nombreSugerido([{ nombre: 'caja 1' }, { nombre: 'Caja 3' }])).toBe('Caja 2')
  })

  it('la serie se escribe como sea y se guarda sin espacios y en mayúscula', () => {
    expect(limpiarSerie(' tj44 245n 20440 ')).toBe('TJ44245N20440')
    expect(problemaDeLaSerie('')).toBeNull()
    expect(problemaDeLaSerie('tj44245n20440')).toBeNull()
    expect(problemaDeLaSerie('TJ-44245')).toMatch(/letras y números/)
    expect(problemaDeLaSerie('TJ4')).toMatch(/incompleta/)
  })

  it('la API key pegada pierde los saltos de línea y espacios', () => {
    expect(limpiarApiKey('  abc123\n def456 ')).toBe('abc123def456')
  })

  it('MERCADO PAGO: no se guarda sin elegir, ni en modo normal sin pasarla a integrado', () => {
    const base = { proveedor: 'mercadopago' as const, yaPasadaAIntegrado: false, nombre: 'Caja 1', sucursalId: 's1' }
    expect(loQueFaltaParaGuardar({ ...base, elegida: null })).toBe('Elige una máquina.')
    expect(loQueFaltaParaGuardar({ ...base, elegida: { serial: 'X', modo: 'normal' } })).toBe(
      'Primero pásala a modo integrado.',
    )
    expect(
      loQueFaltaParaGuardar({ ...base, elegida: { serial: 'X', modo: 'normal' }, yaPasadaAIntegrado: true }),
    ).toBeNull()
    expect(loQueFaltaParaGuardar({ ...base, elegida: { serial: 'X', modo: 'integrado' } })).toBeNull()
  })

  it('TUU: pide la serie bien escrita, el nombre y el local, en ese orden', () => {
    const base = { proveedor: 'tuu' as const, serieEscrita: 'TJ44245N20440', nombre: 'Caja 1', sucursalId: 's1' }
    expect(loQueFaltaParaGuardar({ ...base, serieEscrita: '  ' })).toBe('Escribe la serie de la máquina.')
    expect(loQueFaltaParaGuardar({ ...base, serieEscrita: 'TJ4' })).toMatch(/incompleta/)
    expect(loQueFaltaParaGuardar({ ...base, nombre: ' ' })).toBe('Ponle un nombre, como Caja 1.')
    expect(loQueFaltaParaGuardar({ ...base, sucursalId: '' })).toBe('Elige en qué local está.')
    expect(loQueFaltaParaGuardar(base)).toBeNull()
  })

  it('el local: el único que hay, o el de la sesión; mirando todos, que elija', () => {
    const uno = [{ id: 's1', activa: true }, { id: 's2', activa: false }]
    expect(localPorDefecto(uno, null)).toBe('s1')
    const dos = [{ id: 's1', activa: true }, { id: 's2', activa: true }]
    expect(localPorDefecto(dos, 's2')).toBe('s2')
    expect(localPorDefecto(dos, null)).toBe('')
    expect(localPorDefecto(dos, 'cerrado')).toBe('')
  })

  it('el modelo de Mercado Pago no repite la palabra Point', () => {
    expect(nombreDelModelo('Point Smart 2')).toBe('Point Smart 2')
    expect(nombreDelModelo('Smart')).toBe('Point Smart')
    expect(nombreDelModelo('')).toBe('Point')
  })
})

describe('lo que muestra con cada respuesta de Probar', () => {
  const caja = { nombre: 'Caja 1', proveedor: 'mercadopago' }

  it('MERCADO PAGO que pasa: lista para cobrar, con el detalle del servidor', () => {
    expect(lecturaDeLaPrueba({ ok: true, detalle: 'Point Smart en modo integrado' }, caja)).toEqual({
      tipo: 'paso',
      titulo: 'Caja 1 está lista para cobrar',
      detalle: 'Point Smart en modo integrado',
    })
  })

  it('MERCADO PAGO que no pasa: dice qué revisar en esa máquina', () => {
    const lectura = lecturaDeLaPrueba({ ok: false, detalle: 'La máquina no está en modo integrado' }, caja)
    expect(lectura).toEqual({
      tipo: 'no-paso',
      titulo: 'La prueba no pasó',
      detalle: 'La máquina no está en modo integrado',
      revisar: QUE_REVISAR.mercadopago,
    })
  })

  it('TUU con la API KEY MALA: falla y lo dice en palabras (M2-CA2)', () => {
    const lectura = lecturaDeLaPrueba(
      { ok: false, detalle: 'TUU no reconoce la API key' },
      { nombre: 'Caja 1', proveedor: 'tuu' },
    )
    expect(lectura.tipo).toBe('no-paso')
    if (lectura.tipo !== 'no-paso') return
    expect(lectura.detalle).toBe('TUU no reconoce la API key')
    expect(lectura.revisar[0]).toMatch(/llave de la máquina/)
  })

  it('un no-paso sin detalle igual dice algo', () => {
    const lectura = lecturaDeLaPrueba({ ok: false, detalle: '' }, caja)
    expect(lectura.tipo === 'no-paso' && lectura.detalle).toBe('No pudimos confirmar la máquina.')
  })

  it('TUU que mandó el cobro de prueba: hay que seguir el intento', () => {
    expect(
      lecturaDeLaPrueba({ ok: true, detalle: 'Rechaza el cobro', intentoId: 'i-1' }, { nombre: 'Caja 1', proveedor: 'tuu' }),
    ).toEqual({ tipo: 'siguiendo', intentoId: 'i-1' })
  })

  it('un ok false con intento no se queda esperando: lo que ya falló, falló', () => {
    expect(lecturaDeLaPrueba({ ok: false, detalle: 'No salió', intentoId: 'i-1' }, caja).tipo).toBe('no-paso')
  })
})

describe('siguiendo el cobro de prueba de TUU', () => {
  const caja = { nombre: 'Caja 1' }
  const lectura = (estado: string, llego: boolean, segundos = 10, motivo?: string): LecturaDeLaPrueba =>
    lecturaDelCobroDePrueba({ estado, llegoALaMaquina: llego, segundos, motivo }, caja)

  it('mientras está en la máquina, espera; la ayuda aparece recién después de un rato', () => {
    expect(lectura('en_terminal', true, 5)).toEqual({ tipo: 'esperando', mostrarAyuda: false })
    expect(lectura('pendiente', false, 60)).toEqual({ tipo: 'esperando', mostrarAyuda: true })
    expect(lectura('sin_respuesta', true, 30)).toEqual({ tipo: 'esperando', mostrarAyuda: false })
  })

  it('RECHAZADO EN LA MÁQUINA: la conexión funciona', () => {
    expect(lectura('rechazado', true)).toEqual({
      tipo: 'paso',
      titulo: 'Caja 1 está lista para cobrar',
      detalle: 'La máquina recibió el cobro de prueba y no se cobró nada.',
    })
    expect(lectura('cancelado', true).tipo).toBe('paso')
  })

  it('RECHAZADO SIN HABER LLEGADO a la máquina (la API key mala): no pasó, con el motivo', () => {
    expect(lectura('rechazado', false, 3, 'TUU no reconoce la API key')).toEqual({
      tipo: 'no-paso',
      titulo: 'El cobro de prueba no llegó a la máquina',
      detalle: 'TUU no reconoce la API key',
      revisar: QUE_REVISAR.tuu,
    })
  })

  it('llegó a la máquina si alguna vez estuvo en ella, aunque la última respuesta ya sea el rechazo', () => {
    let llego = false
    llego = llegoALaMaquina(llego, { estado: 'pendiente' })
    expect(llego).toBe(false)
    llego = llegoALaMaquina(llego, { estado: 'en_terminal' })
    llego = llegoALaMaquina(llego, { estado: 'rechazado' })
    expect(llego).toBe(true)
    expect(llegoALaMaquina(false, { estado: 'rechazado', dondeCancelar: 'en_la_maquina' })).toBe(true)
  })

  it('APROBADO: la conexión funciona, pero avisa que ese cobro fue real', () => {
    const aprobado = lectura('aprobado', true)
    expect(aprobado.tipo).toBe('se-cobro')
  })

  it('expirado, o esperando más del tope: la máquina no contestó y se dice qué revisar', () => {
    expect(lectura('expirado', true).tipo).toBe('no-paso')
    const tope = lectura('en_terminal', true, ESPERA_MAXIMA_SEGUNDOS)
    expect(tope.tipo === 'no-paso' && tope.titulo).toBe('La máquina no contestó')
  })

  it('un estado que la pantalla no conoce no la rompe: sigue esperando', () => {
    expect(lectura('estado_nuevo', true, 5)).toEqual({ tipo: 'esperando', mostrarAyuda: false })
  })
})

describe('la lista de máquinas y cuentas', () => {
  it('una máquina encendida con su cuenta conectada está lista para cobrar', () => {
    expect(estadoDeLaMaquina(maquina(), [MP])).toEqual({ texto: 'Lista para cobrar', tono: 'green', ayuda: null })
  })

  it('encendida pero con la cuenta vencida o desconectada NO se muestra como lista', () => {
    expect(estadoDeLaMaquina(maquina(), [conexion({ estado: 'vencida' })]).texto).toBe('Conexión vencida')
    expect(estadoDeLaMaquina(maquina(), []).texto).toBe('Sin cuenta conectada')
    expect(estadoDeLaMaquina(maquina(), [conexion({ estado: 'con_error' })]).tono).toBe('red')
  })

  it('apagada es apagada, tenga la cuenta como la tenga', () => {
    expect(estadoDeLaMaquina(maquina({ activa: false }), []).texto).toBe('Apagada')
  })

  it('la cuenta de TUU con problemas pide una API key nueva', () => {
    expect(estadoDeLaConexion(conexion({ ...TUU, estado: 'con_error' })).ayuda).toMatch(/llave de la máquina/)
    expect(estadoDeLaConexion(MP)).toEqual({ texto: 'Conectada', tono: 'green', ayuda: null })
  })

  it('primero las que cobran, y Caja 2 antes que Caja 10', () => {
    const orden = ordenarMaquinas([
      maquina({ nombre: 'Caja 10' }),
      maquina({ nombre: 'Barra', activa: false }),
      maquina({ nombre: 'Caja 2' }),
    ]).map((m) => m.nombre)
    expect(orden).toEqual(['Caja 2', 'Caja 10', 'Barra'])
  })

  it('al desconectar dice cuántas máquinas se apagan, en singular y en plural', () => {
    expect(textoAlDesconectar(0)).toBe('Lo que ya cobraste queda como está.')
    expect(textoAlDesconectar(1)).toMatch(/^Su máquina se apaga/)
    expect(textoAlDesconectar(3)).toMatch(/^Sus 3 máquinas se apagan/)
  })

  it('cuántas máquinas tiene la cuenta, en palabras', () => {
    expect(textoDeCuantas(0)).toBe('Sin máquinas')
    expect(textoDeCuantas(1)).toBe('1 máquina')
    expect(textoDeCuantas(4)).toBe('4 máquinas')
  })

  it('al editar se manda solo lo que cambió; sin cambios no se manda nada', () => {
    const caja = { nombre: 'Caja 1', sucursalId: 's1' }
    expect(cambiosDeLaMaquina(caja, { nombre: ' Caja 1 ', sucursalId: 's1' })).toBeNull()
    expect(cambiosDeLaMaquina(caja, { nombre: 'Barra', sucursalId: 's1' })).toEqual({ nombre: 'Barra' })
    expect(cambiosDeLaMaquina(caja, { nombre: 'Caja 1', sucursalId: 's2' })).toEqual({ sucursalId: 's2' })
    // Un nombre borrado no se guarda en blanco.
    expect(cambiosDeLaMaquina(caja, { nombre: '', sucursalId: 's1' })).toBeNull()
  })
})

describe('este equipo (D6)', () => {
  function almacen() {
    const datos = new Map<string, string>()
    return {
      datos,
      getItem: (k: string) => datos.get(k) ?? null,
      setItem: (k: string, v: string) => void datos.set(k, v),
      removeItem: (k: string) => void datos.delete(k),
    }
  }

  it('recuerda su máquina por local, con la clave que lee el punto de venta y el id tal cual', () => {
    const a = almacen()
    expect(claveDeEsteEquipo('s1')).toBe('gestio.maquina.s1')
    expect(maquinaDeEsteEquipo('s1', a)).toBeNull()
    expect(usarEnEsteEquipo('s1', 'm1', a)).toBe(true)
    expect(a.datos.get('gestio.maquina.s1')).toBe('m1')
    expect(maquinaDeEsteEquipo('s1', a)).toBe('m1')
    expect(maquinaDeEsteEquipo('s2', a)).toBeNull()
  })

  it('al cambiar la máquina de local se olvida en el local de antes, y solo si era esa', () => {
    const a = almacen()
    usarEnEsteEquipo('s1', 'm1', a)
    olvidarEnEsteEquipo('s1', 'otra', a)
    expect(maquinaDeEsteEquipo('s1', a)).toBe('m1')
    olvidarEnEsteEquipo('s1', 'm1', a)
    expect(maquinaDeEsteEquipo('s1', a)).toBeNull()
  })

  it('sin almacén (ventana privada) no rompe: no recuerda y lo dice', () => {
    expect(usarEnEsteEquipo('s1', 'm1', null)).toBe(false)
    expect(maquinaDeEsteEquipo('s1', null)).toBeNull()
    const quePincha = {
      getItem: () => {
        throw new Error('bloqueado')
      },
      setItem: () => {
        throw new Error('bloqueado')
      },
      removeItem: () => {
        throw new Error('bloqueado')
      },
    }
    expect(usarEnEsteEquipo('s1', 'm1', quePincha)).toBe(false)
    expect(maquinaDeEsteEquipo('s1', quePincha)).toBeNull()
    expect(() => olvidarEnEsteEquipo('s1', 'm1', quePincha)).not.toThrow()
  })
})

describe('el aviso tributario', () => {
  it('dice lo del SII para cualquier máquina, y lo de Haulmer solo en TUU', () => {
    const mp = avisoTributario('mercadopago')
    expect(mp.texto).toMatch(/siempre emite boleta/)
    expect(mp.avisarleAHaulmer).toBeNull()
    expect(avisoTributario('tuu').avisarleAHaulmer).toMatch(/Haulmer tu modelo de emisión/)
  })

  it('sin guiones ni rayas', () => {
    const tuu = avisoTributario('tuu')
    for (const texto of [tuu.titulo, tuu.texto, tuu.comoDeclarar, tuu.avisarleAHaulmer ?? '']) {
      expect(texto).not.toMatch(/[–—]| - /)
    }
  })
})

describe('mientras el backend no exista', () => {
  it('la ruta que no existe se reconoce, y un 404 de algo borrado no', () => {
    expect(seEstaHabilitando('Cannot GET /pagos-pos/conexiones')).toBe(true)
    expect(seEstaHabilitando('Cannot POST /pagos-pos/terminales/abc/prueba')).toBe(true)
    expect(seEstaHabilitando(mensajeDeRespuesta(404, undefined))).toBe(true)
    expect(seEstaHabilitando('No encontramos esa terminal POS. Puede que se haya borrado.')).toBe(false)
    expect(seEstaHabilitando(null)).toBe(false)
  })

  it('en el asistente, el error de una ruta que falta se dice en palabras', () => {
    expect(mensajeDelError(new Error('Cannot POST /pagos-pos/conexiones/tuu'), 'x')).toBe(TEXTO_SE_ESTA_HABILITANDO)
    expect(mensajeDelError(new Error('La serie ya está conectada'), 'x')).toBe('La serie ya está conectada')
    expect(mensajeDelError('cualquier cosa', 'No se pudo guardar')).toBe('No se pudo guardar')
  })

  it('MERCADO PAGO NO DISPONIBLE en esta instalación: se dice sin romper y ofrece TUU', () => {
    expect(lecturaDelErrorDeMercadoPago(new ErrorDelSistemaError(503)).titulo).toBe(
      'Mercado Pago no está disponible por ahora',
    )
    expect(lecturaDelErrorDeMercadoPago(new ErrorDelSistemaError(503)).detalle).toMatch(/TUU/)
    expect(lecturaDelErrorDeMercadoPago(new SinConexionError()).titulo).toBe('No pudimos conectarnos')
    expect(lecturaDelErrorDeMercadoPago(new Error('Cannot POST /pagos-pos/conexiones/mercadopago/autorizar')).titulo).toMatch(
      /habilitando/,
    )
    expect(lecturaDelErrorDeMercadoPago(new Error('Mercado Pago no está configurado'))).toEqual({
      titulo: 'No pudimos abrir Mercado Pago',
      detalle: 'Mercado Pago no está configurado',
    })
  })
})

// ---------------------------------------------------------------------------
// La segunda puerta: pegar la credencial de la cuenta
// ---------------------------------------------------------------------------

function proveedor(cambios: Partial<ProveedorParaConectar> = {}): ProveedorParaConectar {
  return { proveedor: 'mercadopago', forma: 'boton', disponible: true, ...cambios }
}

/** El error tal como llega desde `api/client.ts`: con el mensaje, el status y el código. */
function delServidor(status: number, codigo: string | null, mensaje: string): Error {
  const cuerpo = codigo === null ? { message: mensaje } : { code: codigo, message: mensaje }
  return conDetalle(new RespuestaConError(mensaje, status, cuerpo), status, codigo)
}

describe('de qué formas se puede conectar cada marca', () => {
  it('MERCADO PAGO CON LAS DOS PUERTAS: el botón y pegar la credencial, el botón primero', () => {
    const lista = [proveedor({ formas: ['credencial', 'boton'] })]
    expect(formasDeConectar('mercadopago', lista)).toEqual(['boton', 'credencial'])
  })

  it('TUU se conecta pegando su clave, como siempre', () => {
    const lista = [proveedor({ proveedor: 'tuu', forma: 'api_key', formas: ['credencial'] })]
    expect(formasDeConectar('tuu', lista)).toEqual(['credencial'])
  })

  it('SI EL SERVIDOR NO LISTA LAS FORMAS, el asistente se comporta como hoy', () => {
    // El backend de antes: solo el campo viejo.
    expect(formasDeConectar('mercadopago', [proveedor()])).toEqual(['boton'])
    expect(formasDeConectar('tuu', [proveedor({ proveedor: 'tuu', forma: 'api_key' })])).toEqual(['credencial'])
    // Y si la lectura de proveedores ni siquiera llegó.
    expect(formasDeConectar('mercadopago', null)).toEqual(['boton'])
    expect(formasDeConectar('tuu', undefined)).toEqual(['credencial'])
    // O si la marca no está en la lista.
    expect(formasDeConectar('mercadopago', [proveedor({ proveedor: 'tuu', forma: 'api_key' })])).toEqual(['boton'])
  })

  it('una forma que esta pantalla no conoce se ignora, no se ofrece', () => {
    const lista = [proveedor({ formas: ['boton', 'telepatia' as unknown as 'credencial'] })]
    expect(formasDeConectar('mercadopago', lista)).toEqual(['boton'])
  })

  it('cada puerta tiene su nombre, sin guiones ni rayas', () => {
    expect(NOMBRE_DE_LA_FORMA.credencial).toMatch(/llave de la máquina/i)
    for (const texto of Object.values(NOMBRE_DE_LA_FORMA)) expect(texto).not.toMatch(/[–—]| - /)
  })
})

describe('pegar la credencial de Mercado Pago', () => {
  it('ELEGIR PEGAR LA CREDENCIAL lleva al paso de pegarla, sin pasar por el botón', () => {
    expect(pasoAlElegir('mercadopago', [], 'credencial')).toEqual({ paso: 'mp-credencial', motivo: 'nueva' })
    // Y sin decir la forma, todo sigue como antes.
    expect(pasoAlElegir('mercadopago', [])).toEqual({ paso: 'mp-cuenta', motivo: 'nueva' })
  })

  it('si ya había una credencial que dejó de servir, avisa que la nueva reemplaza a esa', () => {
    expect(pasoAlElegir('mercadopago', [conexion({ estado: 'con_error', conectadaPor: 'credencial' })], 'credencial')).toEqual(
      { paso: 'mp-credencial', motivo: 'cambiar' },
    )
  })

  it('con la cuenta ya conectada no se vuelve a pedir la credencial: va a elegir la máquina', () => {
    expect(pasoAlElegir('mercadopago', [MP], 'credencial')).toEqual({ paso: 'mp-maquina', conexionId: 'c-mp' })
  })

  it('el paso de la credencial es el 2, y volver desde ahí es volver a elegir la máquina', () => {
    const paso: PasoDelAsistente = { paso: 'mp-credencial', motivo: 'nueva' }
    expect(numeroDelPaso(paso)).toBe(2)
    expect(pasoAnterior(paso)).toEqual({ paso: 'elegir' })
  })

  it('la credencial pegada pierde los saltos de línea y los espacios', () => {
    expect(limpiarCredencial(' APP_USR\n1234 \n')).toBe('APP_USR1234')
  })

  it('ATAJA LA CREDENCIAL DE PRUEBA, que es el error que se comete de verdad', () => {
    const prueba = problemaDeLaCredencial('TEST-4444444444444444-092912-aaaaaaaaaaaaaaaaaaaaaaaa')
    expect(prueba).toMatch(/Credenciales de producción/)
    expect(problemaDeLaCredencial('test-4444')).toMatch(/Credenciales de producción/)
  })

  it('una credencial cortada se avisa; una entera pasa; vacía no es un error todavía', () => {
    expect(problemaDeLaCredencial('APP_USR-123')).toMatch(/incompleta/)
    expect(problemaDeLaCredencial('APP_USR-4444444444444444-092912-aaaa')).toBeNull()
    expect(problemaDeLaCredencial('   ')).toBeNull()
  })

  it('lo que falta para guardar: primero pegarla, después que esté bien', () => {
    expect(loQueFaltaParaLaCredencial('')).toBe('Pega la llave de la máquina para seguir.')
    expect(loQueFaltaParaLaCredencial('TEST-4444444444444444-092912-aaaa')).toMatch(/producción/)
    expect(loQueFaltaParaLaCredencial('APP_USR-4444444444444444-092912-aaaa')).toBeNull()
  })

  it('dice en dos líneas dónde sacarla, y avisa que no se renueva sola, sin guiones ni rayas', () => {
    expect(DONDE_SACAR_LA_CREDENCIAL).toHaveLength(2)
    expect(DONDE_SACAR_LA_CREDENCIAL[0]).toMatch(/Tus integraciones/)
    expect(DONDE_SACAR_LA_CREDENCIAL[1]).toMatch(/Access Token/)
    expect(LA_CREDENCIAL_NO_SE_RENUEVA).toMatch(/no se renueva sola/)
    for (const texto of [...DONDE_SACAR_LA_CREDENCIAL, LA_CREDENCIAL_NO_SE_RENUEVA]) {
      expect(texto).not.toMatch(/[–—]| - /)
    }
  })
})

describe('cuando no se puede guardar la credencial', () => {
  it('RECHAZADA POR MERCADO PAGO: se dice con sus palabras y el dueño la vuelve a pegar', () => {
    const error = delServidor(
      422,
      'CREDENCIAL_RECHAZADA',
      'Mercado Pago no aceptó esa credencial: copia el Access Token de producción de tu cuenta',
    )
    expect(lecturaDelErrorDeLaCredencial(error)).toEqual({
      titulo: 'Esa llave no sirve',
      detalle: 'Mercado Pago no aceptó esa credencial: copia el Access Token de producción de tu cuenta',
      rechazada: true,
    })
  })

  it('EL AVISO NO DICE DOS VECES LO MISMO: el título no repite el comienzo del mensaje', () => {
    // El mensaje del rechazo lo redacta el backend y empieza nombrando al
    // proveedor (así está en el contrato). Un título que dijera eso mismo dejaba
    // la frase repetida, una debajo de la otra, en el error que más se ve.
    const conMensaje = lecturaDelErrorDeLaCredencial(
      delServidor(
        422,
        'CREDENCIAL_RECHAZADA',
        'Mercado Pago no aceptó esa credencial: copia el Access Token de producción de tu cuenta.',
      ),
    )
    expect(conMensaje.detalle.toLowerCase().startsWith(conMensaje.titulo.toLowerCase())).toBe(false)

    // Y sin mensaje del servidor, el título igual dice qué pasó y el detalle qué hacer.
    const sinMensaje = lecturaDelErrorDeLaCredencial(delServidor(422, 'CREDENCIAL_RECHAZADA', ''))
    expect(sinMensaje.titulo).toBe('Esa llave no sirve')
    expect(sinMensaje.detalle.toLowerCase().startsWith(sinMensaje.titulo.toLowerCase())).toBe(false)
  })

  it('rechazada con un 401 se lee igual: manda el código, no el número', () => {
    const lectura = lecturaDelErrorDeLaCredencial(delServidor(401, 'CREDENCIAL_RECHAZADA', ''))
    expect(lectura.rechazada).toBe(true)
    expect(lectura.detalle).toMatch(/Access Token de producción/)
  })

  it('un problema que no es la credencial no la marca como rechazada', () => {
    const sinRuta = lecturaDelErrorDeLaCredencial(new Error('Cannot POST /pagos-pos/conexiones/mercadopago/credencial'))
    expect(sinRuta).toEqual({
      titulo: 'No pudimos guardar la llave de la máquina',
      detalle: TEXTO_SE_ESTA_HABILITANDO,
      rechazada: false,
    })
    expect(lecturaDelErrorDeLaCredencial(new SinConexionError())).toEqual({
      titulo: 'No pudimos conectarnos',
      detalle: new SinConexionError().message,
      rechazada: false,
    })
  })
})

describe('la cuenta conectada dice por dónde se conectó', () => {
  it('lo dice en su línea chica, junto a la cuenta y cuántas máquinas tiene', () => {
    expect(detalleDeLaConexion(conexion({ conectadaPor: 'boton' }), 2)).toBe(
      'almacen@correo.cl · 2 máquinas · conectada con el botón',
    )
    expect(detalleDeLaConexion(conexion({ conectadaPor: 'credencial' }), 1)).toBe(
      'almacen@correo.cl · 1 máquina · conectada con la llave que pegaste',
    )
  })

  it('un backend que no lo manda no inventa nada: la línea queda como estaba', () => {
    expect(detalleDeLaConexion(conexion(), 0)).toBe('almacen@correo.cl · Sin máquinas')
    expect(detalleDeLaConexion({ proveedor: 'tuu', cuenta: null }, 1)).toBe('Llave de la máquina guardada · 1 máquina')
    expect(comoQuedoConectada(undefined)).toBeNull()
  })

  it('EN TUU NO SE DICE, porque no hay otra puerta: la línea no repite lo mismo', () => {
    // El backend manda `conectadaPor: 'credencial'` en toda conexión de TUU, que
    // es la única forma que tiene. La línea ya dice "Llave de la máquina guardada".
    expect(detalleDeLaConexion({ proveedor: 'tuu', cuenta: null, conectadaPor: 'credencial' }, 1)).toBe(
      'Llave de la máquina guardada · 1 máquina',
    )
  })

  it('UNA CUENTA POR CREDENCIAL CON PROBLEMAS pide pegar una nueva, no apretar el botón', () => {
    expect(estadoDeLaConexion(conexion({ estado: 'con_error', conectadaPor: 'credencial' })).ayuda).toBe(
      'La llave de la máquina no está funcionando. Pega una nueva.',
    )
    expect(estadoDeLaConexion(conexion({ estado: 'vencida', conectadaPor: 'credencial' })).ayuda).toBe(
      'Pega la llave de la máquina de nuevo para seguir cobrando.',
    )
    // La del botón sigue diciendo lo de siempre.
    expect(estadoDeLaConexion(conexion({ estado: 'con_error', conectadaPor: 'boton' })).ayuda).toBe('Vuelve a conectarla.')
  })

  it('VOLVER A CONECTAR va por donde se conectó, y el botón lo dice', () => {
    const porCredencial = conexion({ estado: 'vencida', conectadaPor: 'credencial' })
    expect(pasoAlVolverAConectar(porCredencial)).toEqual({ paso: 'mp-credencial', motivo: 'cambiar' })
    expect(textoDeVolverAConectar(porCredencial)).toBe('Pegar una llave nueva')

    const porBoton = conexion({ estado: 'vencida', conectadaPor: 'boton' })
    expect(pasoAlVolverAConectar(porBoton)).toEqual({ paso: 'mp-cuenta', motivo: 'vencida' })
    expect(textoDeVolverAConectar(porBoton)).toBe('Volver a conectar')
    // Suelto en el aviso del asistente se dice de qué cuenta se habla.
    expect(textoDeVolverAConectar(porBoton, true)).toBe('Volver a conectar Mercado Pago')
    expect(textoDeVolverAConectar(porCredencial, true)).toBe('Pegar una llave nueva')
    // Sin el dato, el camino de siempre.
    expect(pasoAlVolverAConectar(conexion({ estado: 'vencida' }))).toEqual({ paso: 'mp-cuenta', motivo: 'vencida' })
  })
})

describe('Getnet y Transbank, por el agente del computador de la caja', () => {
  const GETNET = conexion({ id: 'c-getnet', proveedor: 'getnet', cuenta: null })
  const TRANSBANK = conexion({ id: 'c-tbk', proveedor: 'transbank', cuenta: null })

  it('ELEGIRLAS LLEVA A EMPAREJAR EL AGENTE; sin conexión la crea ese paso, de un toque', () => {
    expect(pasoAlElegir('getnet', [])).toEqual({ paso: 'agente', marca: 'getnet', conexionId: null })
    expect(pasoAlElegir('transbank', [MP, TUU])).toEqual({ paso: 'agente', marca: 'transbank', conexionId: null })
  })

  it('con la conexión de la marca ya hecha la usa, y no la de la otra marca', () => {
    expect(pasoAlElegir('getnet', [MP, GETNET, TRANSBANK])).toEqual({ paso: 'agente', marca: 'getnet', conexionId: 'c-getnet' })
    expect(pasoAlElegir('transbank', [GETNET, TRANSBANK])).toEqual({ paso: 'agente', marca: 'transbank', conexionId: 'c-tbk' })
    // Una desconectada no sirve: el paso la vuelve a hacer.
    expect(pasoAlElegir('getnet', [conexion({ ...GETNET, estado: 'con_error' })])).toEqual({
      paso: 'agente',
      marca: 'getnet',
      conexionId: null,
    })
  })

  it('el agente y la máquina son el paso 2; volver de cualquiera de los dos es volver a elegir', () => {
    const agente: PasoDelAsistente = { paso: 'agente', marca: 'getnet', conexionId: null }
    const maquinaPorElAgente: PasoDelAsistente = { paso: 'agente-maquina', marca: 'transbank', conexionId: 'c-tbk' }
    expect(numeroDelPaso(agente)).toBe(2)
    expect(numeroDelPaso(maquinaPorElAgente)).toBe(2)
    expect(pasoAnterior(agente)).toEqual({ paso: 'elegir' })
    // Volver al agente con el computador ya emparejado se saltaría solo: sería volver adelante.
    expect(pasoAnterior(maquinaPorElAgente)).toEqual({ paso: 'elegir' })
  })

  it('cada una tiene una sola puerta, diga lo que diga la lista del servidor, con su nombre', () => {
    expect(formasDeConectar('getnet', null)).toEqual(['red_del_local'])
    expect(formasDeConectar('transbank', [proveedor({ proveedor: 'transbank', formas: ['boton'] })])).toEqual(['cable_del_local'])
    expect(NOMBRE_DE_LA_FORMA.red_del_local).toMatch(/wifi/)
    expect(NOMBRE_DE_LA_FORMA.cable_del_local).toMatch(/cable/)
  })

  it('las puertas del agente no se le ofrecen a Mercado Pago ni a TUU', () => {
    const lista = [proveedor({ formas: ['red_del_local', 'boton', 'cable_del_local'] })]
    expect(formasDeConectar('mercadopago', lista)).toEqual(['boton'])
  })

  describe('si se salta el emparejar', () => {
    const identidad = { id: 'ag-1', llaveCobros: 'LLAVE-A', version: '1.4.0' }

    it('sin emparejar, o con un agente que no contesta, hay que emparejar', () => {
      expect(queHacerConElAgente(null, null)).toBe('emparejar')
      expect(queHacerConElAgente(null, { llaveCobros: 'LLAVE-A' })).toBe('emparejar')
    })

    it('un agente viejo, que no trae llave para firmar, se reinstala', () => {
      expect(queHacerConElAgente({ ...identidad, llaveCobros: null }, null)).toBe('reinstalar')
      expect(queHacerConElAgente({ ...identidad, llaveCobros: '' }, { llaveCobros: 'LLAVE-A' })).toBe('reinstalar')
    })

    it('EMPAREJADO PERO EL SERVIDOR NO TIENE SU LLAVE, o tiene la de otro agente: se registra y se sigue', () => {
      expect(queHacerConElAgente(identidad, null)).toBe('registrar')
      expect(queHacerConElAgente(identidad, { llaveCobros: 'LLAVE-DE-OTRO' })).toBe('registrar')
    })

    it('emparejado y con la misma llave en el servidor: el paso se salta', () => {
      expect(queHacerConElAgente(identidad, { llaveCobros: 'LLAVE-A' })).toBe('seguir')
    })
  })

  it('la IP de Getnet: sin espacios, cuatro números hasta 255, o un nombre en la red', () => {
    expect(limpiarDireccion('getnet', ' 192.168.1.50 ')).toBe('192.168.1.50')
    expect(problemaDeLaDireccion('getnet', '')).toBeNull()
    expect(problemaDeLaDireccion('getnet', '192.168.1.50')).toBeNull()
    expect(problemaDeLaDireccion('getnet', '192.168.1.50:8080')).toBeNull()
    expect(problemaDeLaDireccion('getnet', 'getnet-caja.local')).toBeNull()
    expect(problemaDeLaDireccion('getnet', '192.168.1')).toMatch(/cuatro números/)
    expect(problemaDeLaDireccion('getnet', '192.168.1.300')).toMatch(/cuatro números/)
    expect(problemaDeLaDireccion('getnet', 'http://192.168.1.50')).toMatch(/192\.168\.1\.50/)
  })

  it('el puerto de Transbank: COM en mayúscula aunque se escriba como sea', () => {
    expect(limpiarDireccion('transbank', 'com 3')).toBe('COM3')
    expect(problemaDeLaDireccion('transbank', 'com3')).toBeNull()
    expect(problemaDeLaDireccion('transbank', '/dev/ttyACM0')).toBeNull()
    expect(problemaDeLaDireccion('transbank', '3')).toMatch(/COM3/)
  })

  it('con un solo puerto en el computador queda elegido; con varios o ninguno, que elija', () => {
    expect(puertoPorDefecto(['COM3'])).toBe('COM3')
    expect(puertoPorDefecto(['COM3', 'COM4'])).toBe('')
    expect(puertoPorDefecto([])).toBe('')
    expect(puertoPorDefecto(null)).toBe('')
  })

  it('lo que falta para guardar: primero la IP o el puerto, después nombre y local', () => {
    const datos = { nombre: 'Caja 1', sucursalId: 's1' }
    expect(loQueFaltaParaGuardar({ proveedor: 'getnet', direccionEscrita: '', ...datos })).toBe('Escribe la IP de la máquina.')
    expect(loQueFaltaParaGuardar({ proveedor: 'transbank', direccionEscrita: '', ...datos })).toBe('Elige el puerto de la máquina.')
    expect(loQueFaltaParaGuardar({ proveedor: 'getnet', direccionEscrita: '10.0.0', ...datos })).toMatch(/cuatro números/)
    expect(loQueFaltaParaGuardar({ proveedor: 'transbank', direccionEscrita: 'COM3', nombre: ' ', sucursalId: 's1' })).toMatch(/nombre/)
    expect(loQueFaltaParaGuardar({ proveedor: 'getnet', direccionEscrita: '10.0.0.7', nombre: 'Caja 1', sucursalId: '' })).toMatch(/local/)
    expect(loQueFaltaParaGuardar({ proveedor: 'transbank', direccionEscrita: 'COM3', ...datos })).toBeNull()
  })

  it('el servidor que no acepta la IP o el puerto se reconoce por el código, no por el texto', () => {
    expect(esLaDireccionInvalida(delServidor(400, 'DIRECCION_DE_LA_MAQUINA_INVALIDA', 'Escribe la IP de la máquina'))).toBe(true)
    expect(esLaDireccionInvalida(delServidor(400, null, 'Escribe la IP de la máquina'))).toBe(false)
  })

  it('PROBAR POR EL AGENTE: la que contesta queda lista; la que no, dice qué revisar en esa marca', () => {
    const caja = { nombre: 'Caja 2', proveedor: 'getnet' as const }
    expect(lecturaDeLaPrueba({ ok: true, detalle: '' }, caja)).toEqual({
      tipo: 'paso',
      titulo: 'Caja 2 está lista para cobrar',
      detalle: 'La máquina contesta desde este computador y está en modo integrado.',
    })
    const noContesta = lecturaDeLaPrueba({ ok: false, detalle: 'La máquina no contesta en 192.168.1.50.' }, caja)
    expect(noContesta.tipo).toBe('no-paso')
    if (noContesta.tipo === 'no-paso') expect(noContesta.revisar).toEqual(QUE_REVISAR.getnet)
    const porCable = lecturaDeLaPrueba({ ok: false, detalle: 'x' }, { nombre: 'Caja 1', proveedor: 'transbank' })
    if (porCable.tipo === 'no-paso') expect(porCable.revisar.join(' ')).toMatch(/cable/)
  })

  it('en la lista se ven con su nombre y con su IP o su puerto, no como una serie', () => {
    expect(nombreDelProveedor('getnet')).toBe('Getnet')
    expect(nombreDelProveedor('transbank')).toBe('Transbank')
    expect(textoDeLaDireccion('getnet', '192.168.1.50')).toBe('IP 192.168.1.50')
    expect(textoDeLaDireccion('transbank', 'COM3')).toBe('puerto COM3')
    expect(textoDeLaDireccion('mercadopago', 'N950NCB801293324')).toBeNull()
    expect(detalleDeLaConexion(GETNET, 1)).toBe('Por el computador de la caja · 1 máquina')
  })

  it('ningún texto nuevo lleva guiones ni rayas', () => {
    const textos = [
      ...QUE_REVISAR.getnet,
      ...QUE_REVISAR.transbank,
      NOMBRE_DE_LA_FORMA.red_del_local,
      NOMBRE_DE_LA_FORMA.cable_del_local,
      problemaDeLaDireccion('getnet', '1.2.3') ?? '',
      problemaDeLaDireccion('transbank', 'x') ?? '',
    ]
    for (const texto of textos) expect(texto).not.toMatch(/[–—]| - /)
  })
})
