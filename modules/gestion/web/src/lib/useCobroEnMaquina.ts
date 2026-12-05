import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react'
import {
  CODIGOS_DEL_COBRO,
  cobroIntegradoApi,
  cobroVivoDelError,
  codigoDelError,
  statusDelError,
  type CobroEnMaquina,
  type EstadoDelCobro,
  type MaquinaDeCobro,
} from '../api/cobro-integrado'
import {
  PANTALLA_CERRADA,
  cobroEnMaquina,
  dondeSeCancela,
  esMaquinaConCobroPendiente,
  esMaquinaQueNoContesta,
  hayQuePreguntar,
  nuevoIdDeCobro,
  seOfrece,
  type Accion,
} from './cobro-en-maquina'
import { esVentaVigente } from './estado-venta'
import { crearPreguntador } from './preguntar-sin-apilar'
import { agenteLocal, type CobroEnElAgente } from './agente-local'
import { comoCancelarPorElAgente, constanciaParaLlevar, consultarPorElAgente, paraMostrar, porElAgente } from './cobro-por-el-agente'
import {
  anotarCobro,
  borrarCobroAnotado,
  cobroAnotado,
  guardarMaquina,
  maquinaGuardada,
  maquinaQueCobra,
  maquinasDelLocal,
  maquinasOSinMaquina,
  type CobroAnotado,
} from './maquina-del-equipo'

/** Cada cuánto se pregunta cómo va el cobro (§13.5 del PRD). */
export const CADA_CUANTO_SE_PREGUNTA_MS = 2000
/** Aprobado y la venta sin emitir después de esto: se avisa y se deja seguir vendiendo. */
const ESPERA_DE_LA_VENTA_MS = 20_000
/** Cuánto se ve "Aprobado" antes de que la pantalla se cierre sola. */
const APROBADO_A_LA_VISTA_MS = 1500
/** Un pedido a la máquina que no vuelve en esto: se empieza a preguntar igual. */
const PEDIDO_DEMORADO_MS = 15_000
/** Cuánto espera "Cancelar" a que vuelva el pedido antes de cancelar igual. */
const CANCELAR_ESPERA_EL_PEDIDO_MS = 3000
/** Dos toques más juntos que esto son un doble toque, no dos decisiones. */
const DOBLE_TOQUE_MS = 400

function esperar(ms: number): Promise<null> {
  return new Promise((listo) => setTimeout(() => listo(null), ms))
}

export type MotivoDeVolver = 'otra_forma' | 'a_mano' | 'cancelado'

export interface OpcionesDelCobroEnMaquina {
  /** El local de la sesión. Sin local no hay máquina: se cobra como hoy. */
  sucursalId: string | null
  /** La máquina aprobó y el servidor ya emitió la venta: queda el papel y limpiar la cuenta. */
  alAprobarse: (cobro: CobroEnMaquina, ventaId: string) => void | Promise<void>
  /** Aprobado, pero la venta no se emitió a tiempo. El cliente pagó: se limpia igual. */
  alAprobarseSinVenta: (cobro: CobroEnMaquina | null, ventaId: string) => void
  /** El cobro no se hizo: descartar el borrador y dejar la cuenta para cobrar de otra forma. */
  alVolverALaCuenta: (ventaId: string, motivo: MotivoDeVolver) => Promise<void>
  /** Para cuando el cobro sale aprobado y la respuesta no dice en qué quedó la venta. */
  estadoDeLaVenta: (ventaId: string) => Promise<string | null>
}

/** Cómo terminó el pedido a la máquina, para quien quiere cancelar mientras volvía. */
type ResultadoDelPedido =
  | { resultado: 'existe'; intentoId: string; estado: EstadoDelCobro | null }
  | { resultado: 'no_existe' }
  | { resultado: 'otro_cobro_vivo' }

function mensajeDe(error: unknown): string | null {
  return error instanceof Error && error.message ? error.message : null
}

/**
 * EL COBRO CON LA MÁQUINA DE ESTE EQUIPO: las llamadas, la consulta cada dos
 * segundos y el retomar al recargar. Lo que se decide y lo que se ve está en
 * `cobro-en-maquina.ts`, que se prueba sin navegador.
 */
export function useCobroEnMaquina(opciones: OpcionesDelCobroEnMaquina) {
  const { sucursalId } = opciones
  // Por ref: el punto de venta pasa funciones nuevas en cada render y las
  // llamadas asíncronas tienen que usar las de ahora, no las del momento en que empezaron.
  const opcionesRef = useRef(opciones)
  opcionesRef.current = opciones

  const [estado, dispatch] = useReducer(cobroEnMaquina, PANTALLA_CERRADA)
  const estadoRef = useRef(estado)
  estadoRef.current = estado

  // ---------------------------------------------------------------------------
  // Las máquinas del local y la que usa este equipo.
  // ---------------------------------------------------------------------------
  const [todas, setTodas] = useState<MaquinaDeCobro[]>([])
  useEffect(() => {
    if (!sucursalId) {
      setTodas([])
      return
    }
    let vigente = true
    // Sin permiso, sin el backend del cobro integrado (404) o sin conexión: no
    // hay máquina, y el punto de venta cobra exactamente como hoy.
    void maquinasOSinMaquina(cobroIntegradoApi.maquinas).then((lista) => {
      if (vigente) setTodas(lista)
    })
    return () => {
      vigente = false
    }
  }, [sucursalId])

  const [guardadaId, setGuardadaId] = useState<string | null>(() => maquinaGuardada(sucursalId))
  useEffect(() => {
    setGuardadaId(maquinaGuardada(sucursalId))
    // La configuración puede elegir la máquina desde otra pestaña ("Usar en este equipo").
    const alCambiar = () => setGuardadaId(maquinaGuardada(sucursalId))
    window.addEventListener('storage', alCambiar)
    return () => window.removeEventListener('storage', alCambiar)
  }, [sucursalId])

  const maquinas = useMemo(() => maquinasDelLocal(todas, sucursalId), [todas, sucursalId])
  const todasRef = useRef(todas)
  todasRef.current = todas
  /** Getnet o Transbank: dónde le habla el agente a la máquina de ese cobro (29-10-2026). Null en las demás. */
  const delAgente = useCallback((maquinaId: string | null) => porElAgente(todasRef.current.find((m) => m.id === maquinaId)), [])
  /** Lo último que contó el agente del cobro en curso: si la máquina lo tiene, se cancela allá. */
  const enLaMaquinaRef = useRef<CobroEnElAgente | null>(null)
  const maquina = useMemo(() => maquinaQueCobra(todas, sucursalId, guardadaId), [todas, sucursalId, guardadaId])
  const maquinaRef = useRef(maquina)
  maquinaRef.current = maquina

  const elegirMaquina = useCallback(
    (terminalId: string | null) => {
      guardarMaquina(sucursalId, terminalId)
      setGuardadaId(terminalId)
    },
    [sucursalId],
  )

  /** La máquina falló y ESTA venta se cobra a mano. La siguiente vuelve a probar con la máquina. */
  const [aManoEstaVenta, setAManoEstaVenta] = useState(false)
  const volverALaMaquina = useCallback(() => setAManoEstaVenta(false), [])

  /**
   * Un solo cobro a la vez, marcado en el mismo instante. El estado de React se
   * entera en el render siguiente, y un doble toque cabe antes de ese render.
   */
  const enUso = useRef(false)
  useEffect(() => {
    if (estado.fase === 'cerrada') enUso.current = false
  }, [estado.fase])

  // ---------------------------------------------------------------------------
  // Mandar el cobro.
  // ---------------------------------------------------------------------------
  const pedidoEnVuelo = useRef<Promise<ResultadoDelPedido> | null>(null)

  const mandar = useCallback(
    (anotado: CobroAnotado) => {
      const { intentoId, ventaId, maquinaId } = anotado
      const pedido = (async (): Promise<ResultadoDelPedido> => {
        try {
          const cobro = await cobroIntegradoApi.cobrar({ id: intentoId, ventaId, terminalId: maquinaId })
          if (cobro !== null && cobro.id !== intentoId) {
            // El servidor contestó con OTRO cobro (el que ya estaba vivo para esta venta): se sigue ese.
            dispatch({ tipo: 'hay_otro_cobro_vivo', intentoId: cobro.id })
            anotarCobro(sucursalId, { ...anotado, intentoId: cobro.id, anotadoEn: Date.now() })
            return { resultado: 'existe', intentoId: cobro.id, estado: null }
          }
          const agente = delAgente(maquinaId)
          if (cobro !== null && agente !== null && cobro.estado !== 'rechazado' && cobro.estado !== 'cancelado' && cobro.estado !== 'aprobado') {
            // Getnet o Transbank: el servidor ya lo guardó, y ahora el agente se lo manda a la
            // máquina. Si el agente no lo toma, la pantalla dice que la máquina no contesta.
            try {
              enLaMaquinaRef.current = await agenteLocal.cobrar({ idCobro: intentoId, marca: agente.marca, direccion: agente.direccion, monto: cobro.monto })
            } catch {
              enLaMaquinaRef.current = null
            }
            const mostrado = paraMostrar(cobro, enLaMaquinaRef.current, agente.marca)
            dispatch({ tipo: 'respuesta', cobro: mostrado })
            return { resultado: 'existe', intentoId, estado: mostrado.estado }
          }
          if (cobro !== null) {
            dispatch({ tipo: 'respuesta', cobro })
            return { resultado: 'existe', intentoId, estado: cobro.estado }
          }
          // Contestó bien pero sin un cobro legible: la consulta dirá cómo va.
          dispatch({ tipo: 'pedido_sin_confirmar', mensaje: null, maquinaNoContesta: false })
          return { resultado: 'existe', intentoId, estado: null }
        } catch (error) {
          if (codigoDelError(error) === CODIGOS_DEL_COBRO.yaHayUnCobroEnCurso) {
            // Esta venta ya tiene un cobro vivo: se sigue ESE, nunca se manda otro.
            const vivo =
              cobroVivoDelError(error) ??
              (await cobroIntegradoApi
                .abiertos(maquinaId)
                .then((abiertos) => abiertos.find((c) => c.venta?.id === ventaId)?.id ?? null)
                .catch(() => null))
            if (vivo !== null) {
              dispatch({ tipo: 'hay_otro_cobro_vivo', intentoId: vivo })
              anotarCobro(sucursalId, { ...anotado, intentoId: vivo, anotadoEn: Date.now() })
              return { resultado: 'existe', intentoId: vivo, estado: null }
            }
            dispatch({ tipo: 'otro_cobro_vivo_sin_ubicar', mensaje: mensajeDe(error) })
            return { resultado: 'otro_cobro_vivo' }
          }

          // Antes de decir que no se pudo, se pregunta si el cobro quedó creado
          // igual: el pedido pudo llegar y perderse la respuesta.
          const codigo = codigoDelError(error)
          const mensaje = codigo !== null ? mensajeDe(error) : null
          const maquinaNoContesta = esMaquinaQueNoContesta(codigo)
          // Si el cobro rebotó porque la máquina quedó con uno pendiente, la
          // pantalla lo dice así y no como un rechazo.
          const maquinaOcupada = esMaquinaConCobroPendiente(codigo, mensaje)
          try {
            const cobro = await cobroIntegradoApi.consultar(intentoId)
            if (cobro !== null) {
              dispatch({ tipo: 'respuesta', cobro })
              return { resultado: 'existe', intentoId, estado: cobro.estado }
            }
          } catch (consulta) {
            if (statusDelError(consulta) === 404) {
              dispatch({ tipo: 'no_se_pudo_mandar', mensaje, maquinaNoContesta, maquinaOcupada })
              return { resultado: 'no_existe' }
            }
          }
          // No se sabe: se sigue preguntando, y mientras tanto no se ofrece cobrar de nuevo.
          dispatch({ tipo: 'pedido_sin_confirmar', mensaje, maquinaNoContesta })
          return { resultado: 'existe', intentoId, estado: null }
        }
      })()
      pedidoEnVuelo.current = pedido
      void pedido.finally(() => {
        if (pedidoEnVuelo.current === pedido) pedidoEnVuelo.current = null
      })
    },
    [sucursalId, delAgente],
  )

  const cobrar = useCallback(
    (venta: { ventaId: string; monto: number; documento: string | null }): boolean => {
      const m = maquinaRef.current
      if (m === null) return false
      // Un doble toque: el cobro ya está en pantalla, no hay nada más que hacer ni que avisar.
      if (enUso.current) return true
      enUso.current = true
      const anotado: CobroAnotado = {
        intentoId: nuevoIdDeCobro(),
        ventaId: venta.ventaId,
        maquinaId: m.id,
        maquinaNombre: m.nombre,
        monto: venta.monto,
        anotadoEn: Date.now(),
      }
      dispatch({
        tipo: 'empezar',
        intentoId: anotado.intentoId,
        ventaId: venta.ventaId,
        maquinaId: m.id,
        maquina: m.nombre,
        monto: venta.monto,
        documento: venta.documento,
      })
      // Se anota ANTES de mandar: si la página se recarga en el medio, este equipo sabe qué cobro retomar.
      anotarCobro(sucursalId, anotado)
      mandar(anotado)
      return true
    },
    [sucursalId, mandar],
  )

  // ---------------------------------------------------------------------------
  // Retomar al recargar (M1-RF7): solo el cobro que anotó este equipo.
  // ---------------------------------------------------------------------------
  useEffect(() => {
    const anotado = cobroAnotado(sucursalId)
    if (anotado === null) return
    let vigente = true
    void (async () => {
      let cobro: CobroEnMaquina | null = null
      try {
        const abiertos = await cobroIntegradoApi.abiertos(anotado.maquinaId)
        cobro = abiertos.find((c) => c.id === anotado.intentoId) ?? null
      } catch {
        // Sin la lista de abiertos, se pregunta por el cobro directo.
      }
      if (cobro === null) {
        try {
          // Ya no está vivo: puede haber terminado mientras la página se recargaba.
          cobro = await cobroIntegradoApi.consultar(anotado.intentoId)
        } catch (error) {
          if (statusDelError(error) === 404) {
            borrarCobroAnotado(sucursalId)
            return
          }
          // Sin conexión: se retoma igual, esperando, y la consulta periódica lo resuelve.
        }
      }
      if (!vigente || enUso.current) return
      enUso.current = true
      dispatch({
        tipo: 'retomar',
        intentoId: anotado.intentoId,
        ventaId: anotado.ventaId,
        maquinaId: anotado.maquinaId,
        maquina: anotado.maquinaNombre,
        monto: anotado.monto,
        cobro,
      })
    })()
    return () => {
      vigente = false
    }
  }, [sucursalId])

  // ---------------------------------------------------------------------------
  // Preguntar cada dos segundos hasta un estado final, sin apilar consultas.
  // ---------------------------------------------------------------------------
  const preguntar = hayQuePreguntar(estado)
  const intentoId = estado.intentoId
  const [preguntador] = useState(crearPreguntador)
  useEffect(() => {
    if (!preguntar || intentoId === null) return
    return preguntador.empezar(async (sigueVigente) => {
      try {
        // Getnet o Transbank: primero el agente, que es el único que sabe; la constancia firmada va al servidor.
        const agente = delAgente(estadoRef.current.maquinaId)
        const cobro =
          agente !== null
            ? await consultarPorElAgente(intentoId, agente.marca, {
                leer: async (id) => (enLaMaquinaRef.current = await agenteLocal.cobro(id)),
                llevar: (id, constancia) => cobroIntegradoApi.constancia(id, constancia),
                consultar: (id) => cobroIntegradoApi.consultar(id),
              })
            : await cobroIntegradoApi.consultar(intentoId)
        if (!sigueVigente()) return
        if (cobro === null) {
          dispatch({ tipo: 'sin_conexion' })
          return
        }
        dispatch({ tipo: 'respuesta', cobro })
        // Aprobado sin decir en qué quedó la venta: se le pregunta a la venta.
        const ventaId = cobro.venta?.id ?? estadoRef.current.ventaId
        if (cobro.estado === 'aprobado' && cobro.venta?.estado == null && ventaId !== null) {
          const estadoVenta = await opcionesRef.current.estadoDeLaVenta(ventaId).catch(() => null)
          if (sigueVigente() && estadoVenta !== null && esVentaVigente(estadoVenta)) dispatch({ tipo: 'venta_emitida' })
        }
      } catch (error) {
        if (!sigueVigente()) return
        // Un 404 mientras el pedido sigue en el aire no prueba nada: puede estar por guardarse.
        const noExiste = statusDelError(error) === 404 && pedidoEnVuelo.current === null
        dispatch(noExiste ? { tipo: 'no_existe' } : { tipo: 'sin_conexion' })
      }
    }, CADA_CUANTO_SE_PREGUNTA_MS)
  }, [preguntar, intentoId, preguntador, delAgente])

  // Un pedido que no vuelve no deja la pantalla colgada: se empieza a preguntar igual.
  const enviando = estado.enviando
  useEffect(() => {
    if (!enviando) return
    const reloj = setTimeout(() => dispatch({ tipo: 'pedido_demorado' }), PEDIDO_DEMORADO_MS)
    return () => clearTimeout(reloj)
  }, [enviando, intentoId])

  // Aprobado y la venta no sale: se avisa, sin ofrecer nada que cobre de nuevo.
  const esperandoLaVenta = estado.fase === 'aprobado' && !estado.ventaEmitida && !estado.boletaDemorada
  useEffect(() => {
    if (!esperandoLaVenta) return
    const reloj = setTimeout(() => dispatch({ tipo: 'boleta_demorada' }), ESPERA_DE_LA_VENTA_MS)
    return () => clearTimeout(reloj)
  }, [esperandoLaVenta, intentoId])

  // Aprobado con la venta emitida: el papel, la cuenta limpia, y se cierra sola.
  const terminado = useRef<string | null>(null)
  const listo = estado.fase === 'aprobado' && estado.ventaEmitida
  useEffect(() => {
    if (!listo || intentoId === null) return
    const e = estadoRef.current
    if (terminado.current !== intentoId && e.cobro !== null && e.ventaId !== null) {
      terminado.current = intentoId
      borrarCobroAnotado(sucursalId)
      void Promise.resolve(opcionesRef.current.alAprobarse(e.cobro, e.ventaId)).catch(() => undefined)
    }
    const reloj = setTimeout(() => dispatch({ tipo: 'cerrar' }), APROBADO_A_LA_VISTA_MS)
    return () => clearTimeout(reloj)
  }, [listo, intentoId, sucursalId])

  // Cancelado desde acá: se vuelve sola a la cuenta.
  const canceladoAqui = estado.fase === 'cancelado_aqui'
  useEffect(() => {
    if (!canceladoAqui) return
    const ventaId = estadoRef.current.ventaId
    dispatch({ tipo: 'volviendo' })
    borrarCobroAnotado(sucursalId)
    void (async () => {
      if (ventaId !== null) await opcionesRef.current.alVolverALaCuenta(ventaId, 'cancelado').catch(() => undefined)
      dispatch({ tipo: 'cerrar' })
    })()
  }, [canceladoAqui, sucursalId])

  // ---------------------------------------------------------------------------
  // Lo que aprieta la persona.
  // ---------------------------------------------------------------------------
  const cancelarElCobro = useCallback(async () => {
    let id = estadoRef.current.intentoId
    // El cobro tiene que existir para cancelarlo: si el pedido sigue en el aire,
    // se lo espera un rato. Si no vuelve, se cancela igual: el cobro se guarda
    // antes de ir a la máquina, así que el servidor ya lo conoce.
    const pedido = pedidoEnVuelo.current
    const r = pedido === null ? null : await Promise.race([pedido, esperar(CANCELAR_ESPERA_EL_PEDIDO_MS)])
    if (r !== null) {
      if (r.resultado === 'otro_cobro_vivo') return
      if (r.resultado === 'no_existe' || r.estado === 'rechazado') {
        // No hay nada vivo que cancelar: se vuelve a la cuenta, que es lo que se pidió.
        const ventaId = estadoRef.current.ventaId
        dispatch({ tipo: 'volviendo' })
        borrarCobroAnotado(sucursalId)
        if (ventaId !== null) await opcionesRef.current.alVolverALaCuenta(ventaId, 'cancelado').catch(() => undefined)
        dispatch({ tipo: 'cerrar' })
        return
      }
      // Aprobado justo ahora, la plata entró y manda; y si ya volvió cancelado,
      // la vuelta a la cuenta la hace la fase "cancelado acá".
      if (r.estado === 'aprobado' || r.estado === 'cancelado') return
      id = r.intentoId
    }
    if (id === null) return
    // Getnet o Transbank: solo el agente sabe si la máquina tiene el cobro. Se le pide que lo
    // suelte (Getnet antes de la clave; Transbank no deja y se cancela en la máquina), y en el
    // servidor se cancela solo si ya no hay plata en juego (ver `comoCancelarPorElAgente`).
    const agente = delAgente(estadoRef.current.maquinaId)
    if (agente !== null) {
      const dijo = await agenteLocal.cancelar(id).catch(() => null)
      const como = comoCancelarPorElAgente(agente.marca, dijo, estadoRef.current.dijoQueNo)
      if (como.hacer === 'en_la_maquina') {
        dispatch({ tipo: 'cancelar_en_la_maquina' })
        return
      }
      if (como.hacer === 'avisar') {
        dispatch({ tipo: 'no_se_pudo_cancelar', mensaje: como.mensaje })
        return
      }
    }
    try {
      const cobro = (await cobroIntegradoApi.cancelar(id)) ?? (await cobroIntegradoApi.consultar(id).catch(() => null))
      if (cobro !== null) dispatch({ tipo: 'cancelacion', cobro })
      else dispatch({ tipo: 'no_se_pudo_cancelar', mensaje: 'No pudimos confirmar si se canceló. Mira la máquina.' })
    } catch (error) {
      if (codigoDelError(error) === CODIGOS_DEL_COBRO.cancelarEnLaMaquina) {
        dispatch({ tipo: 'cancelar_en_la_maquina' })
        return
      }
      const mensaje = mensajeDe(error) ?? 'No pudimos cancelarlo. Prueba de nuevo.'
      // Puede haber cambiado justo ahora (aprobado, o cancelado en la máquina): se mira antes de decir nada.
      const despues = await cobroIntegradoApi.consultar(id).catch(() => null)
      if (despues !== null) dispatch({ tipo: 'cancelacion_fallida', cobro: despues, mensaje })
      else dispatch({ tipo: 'no_se_pudo_cancelar', mensaje })
    }
  }, [sucursalId, delAgente])

  /** El último toque, para que un doble toque no mande dos veces lo mismo antes de que la pantalla cambie. */
  const ultimoToque = useRef(0)

  const hacer = useCallback(
    (accion: Accion) => {
      const e = estadoRef.current
      // Lo que la pantalla no ofrece no se hace, aunque llegue por teclado.
      if (!seOfrece(e, accion)) return
      const ahora = Date.now()
      if (ahora - ultimoToque.current < DOBLE_TOQUE_MS) return
      ultimoToque.current = ahora
      switch (accion) {
        case 'cancelar':
          if (dondeSeCancela(e) !== 'aqui') {
            dispatch({ tipo: 'ver_como_cancelar' })
            return
          }
          dispatch({ tipo: 'pedir_cancelar' })
          void cancelarElCobro()
          return

        case 'como_cancelo':
          dispatch({ tipo: 'ver_como_cancelar' })
          return

        case 'si': {
          const id = e.intentoId
          if (id === null) return
          dispatch({ tipo: 'dijo_que_si' })
          void (async () => {
            try {
              // Getnet o Transbank: antes, el agente le pide a la máquina su último comprobante, y
              // si ahora sabe cómo terminó, la constancia firmada va al servidor.
              if (delAgente(e.maquinaId) !== null) {
                const constancia = constanciaParaLlevar(await agenteLocal.revisar(id).catch(() => null))
                if (constancia) await cobroIntegradoApi.constancia(id, constancia).catch(() => null)
              }
              // Nunca se aprueba a mano: el servidor le vuelve a preguntar al proveedor.
              const cobro = (await cobroIntegradoApi.revisar(id)) ?? (await cobroIntegradoApi.consultar(id).catch(() => null))
              dispatch(
                cobro !== null
                  ? { tipo: 'revisado', cobro }
                  : { tipo: 'no_se_pudo_revisar', mensaje: 'No pudimos revisar con la máquina. Prueba de nuevo.' },
              )
            } catch (error) {
              dispatch({
                tipo: 'no_se_pudo_revisar',
                mensaje: mensajeDe(error) ?? 'No pudimos revisar con la máquina. Prueba de nuevo.',
              })
            }
          })()
          return
        }

        case 'no':
          dispatch({ tipo: 'dijo_que_no' })
          void cancelarElCobro()
          return

        case 'intentar_de_nuevo': {
          if (e.ventaId === null || e.maquinaId === null) return
          // Mismo borrador, cobro nuevo: el anterior ya terminó sin plata.
          const anotado: CobroAnotado = {
            intentoId: nuevoIdDeCobro(),
            ventaId: e.ventaId,
            maquinaId: e.maquinaId,
            maquinaNombre: e.maquina,
            monto: e.monto,
            anotadoEn: Date.now(),
          }
          dispatch({ tipo: 'intentar_de_nuevo', intentoId: anotado.intentoId })
          anotarCobro(sucursalId, anotado)
          mandar(anotado)
          return
        }

        case 'otra_forma':
        case 'a_mano': {
          const ventaId = e.ventaId
          dispatch({ tipo: 'volviendo' })
          borrarCobroAnotado(sucursalId)
          if (accion === 'a_mano') setAManoEstaVenta(true)
          void (async () => {
            if (ventaId !== null) await opcionesRef.current.alVolverALaCuenta(ventaId, accion).catch(() => undefined)
            dispatch({ tipo: 'cerrar' })
          })()
          return
        }

        case 'listo':
          dispatch({ tipo: 'cerrar' })
          return

        case 'seguir_vendiendo':
          borrarCobroAnotado(sucursalId)
          if (e.ventaId !== null) opcionesRef.current.alAprobarseSinVenta(e.cobro, e.ventaId)
          dispatch({ tipo: 'cerrar' })
          return
      }
    },
    [sucursalId, mandar, cancelarElCobro, delAgente],
  )

  return {
    /** Las máquinas activas del local, para elegir con cuál cobra este equipo. */
    maquinas,
    /** La máquina de este equipo, o null: sin máquina se cobra como hoy. */
    maquina,
    elegirMaquina,
    aManoEstaVenta,
    volverALaMaquina,
    estado,
    abierta: estado.fase !== 'cerrada',
    cobrar,
    hacer,
  }
}
