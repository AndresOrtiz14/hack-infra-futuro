import { api, http } from './client'
import { detalleDelError } from './error-con-detalle'

/**
 * LAS MÁQUINAS DE TARJETAS DEL NEGOCIO (PRD del cobro integrado, §13.2).
 *
 * Una CONEXIÓN es la cuenta del negocio en un proveedor. Hay dos formas de
 * hacerla: con un BOTÓN, que lleva al proveedor y vuelve (OAuth, Mercado Pago),
 * o pegando una CREDENCIAL de esa cuenta, que es como se conecta TUU y ahora
 * también Mercado Pago. Una MÁQUINA cuelga de una conexión y tiene nombre, local
 * y la cuenta de caja donde entra lo que cobra.
 *
 * TODAS LAS RUTAS VIVEN ACÁ, JUNTAS. El backend (paquete P3) se construyó al
 * mismo tiempo que esta pantalla y puede ajustar un nombre al terminar: que ese
 * ajuste sea cambiar una línea de esta tabla y no buscar cadenas por el código.
 */
export const RUTAS_DE_MAQUINAS = {
  /** Qué se puede conectar en este despliegue y de qué formas. */
  proveedores: '/pagos-pos/proveedores',
  conexiones: '/pagos-pos/conexiones',
  autorizarMercadoPago: '/pagos-pos/conexiones/mercadopago/autorizar',
  /**
   * La vuelta de Mercado Pago. La llama Mercado Pago, no esta pantalla: se deja
   * escrita para que el contrato completo se lea en un solo lugar. Termina
   * redirigiendo a `/configuracion?pestana=maquinas&conexion=ok|error`.
   */
  vueltaDeMercadoPago: '/pagos-pos/conexiones/mercadopago/vuelta',
  conexionTuu: '/pagos-pos/conexiones/tuu',
  /**
   * Conectar pegando la credencial de la cuenta. Vale para Mercado Pago y para
   * TUU; la de TUU sigue teniendo además su ruta propia, que no se toca.
   */
  conexionPorCredencial: (proveedor: string) =>
    `/pagos-pos/conexiones/${encodeURIComponent(proveedor)}/credencial`,
  conexion: (id: string) => `/pagos-pos/conexiones/${encodeURIComponent(id)}`,
  maquinasDisponibles: (conexionId: string) =>
    `/pagos-pos/conexiones/${encodeURIComponent(conexionId)}/maquinas-disponibles`,
  modoIntegrado: (conexionId: string, serial: string) =>
    `/pagos-pos/conexiones/${encodeURIComponent(conexionId)}/maquinas/${encodeURIComponent(serial)}/modo-integrado`,
  terminales: '/pagos-pos/terminales',
  terminal: (id: string) => `/pagos-pos/terminales/${encodeURIComponent(id)}`,
  prueba: (id: string) => `/pagos-pos/terminales/${encodeURIComponent(id)}/prueba`,
  /**
   * El cobro de prueba de TUU se sigue como cualquier cobro (§13.3, paquete P1).
   * Es la única ruta de cobros que usa esta pantalla.
   */
  cobro: (id: string) => `/pagos-pos/cobros/${encodeURIComponent(id)}`,
  /** Getnet o Transbank, de un toque: se hablan por el agente del computador de la caja (29-10-2026). */
  conexionPorElAgente: (proveedor: string) => `/pagos-pos/conexiones/${encodeURIComponent(proveedor)}/por-el-agente`,
  /** El agente registrado en el local: su llave pública, con que el servidor revisa lo que firma. */
  agente: '/pagos-pos/agente',
} as const

/**
 * CÓMO VUELVE MERCADO PAGO A ESTA PANTALLA: la dirección trae la pestaña y cómo
 * salió la conexión. Lo arma el backend al redirigir, así que va con el contrato.
 */
export const VUELTA_DE_MERCADO_PAGO = {
  pestana: 'maquinas',
  parametro: 'conexion',
} as const

export type ProveedorDeMaquina = 'mercadopago' | 'tuu' | 'simulado' | 'getnet' | 'transbank'

export type EstadoDeConexion = 'conectada' | 'vencida' | 'con_error'

/**
 * Cómo se hace una conexión: el botón que va al proveedor, pegar su
 * credencial, o de un toque las que se hablan por el agente del computador de
 * la caja (Getnet por el wifi del local, Transbank por el cable, 29-10-2026).
 */
export type FormaDeConectar = 'boton' | 'credencial' | 'red_del_local' | 'cable_del_local'

/**
 * QUÉ SE PUEDE CONECTAR EN ESTE DESPLIEGUE Y CÓMO.
 *
 * `forma` es el campo viejo y se deja tal cual: hay fronts andando que lo leen.
 * El que manda para esta pantalla es `formas`, que puede traer las dos. Un
 * backend que todavía no lo manda no rompe nada: se cae a lo de siempre.
 */
export interface ProveedorParaConectar {
  proveedor: ProveedorDeMaquina | string
  forma: 'boton' | 'api_key'
  /** Mercado Pago sin las credenciales de HiGestio aparece como no disponible. */
  disponible: boolean
  formas?: FormaDeConectar[]
}

export interface ConexionDeMaquinas {
  id: string
  proveedor: ProveedorDeMaquina
  estado: EstadoDeConexion
  /** Con qué cuenta quedó conectada, cuando el proveedor lo dice. Nunca la credencial. */
  cuenta: string | null
  /** Con el botón o pegando la credencial. Un backend viejo no lo manda. */
  conectadaPor?: FormaDeConectar
  creadaEl: string
}

/** Una máquina de la cuenta del proveedor. Hoy solo Mercado Pago sabe listarlas. */
export interface MaquinaDisponible {
  serial: string
  modelo: string
  /** `normal` no recibe los cobros de HiGestio: hay que pasarla a integrado y reiniciarla. */
  modo: 'integrado' | 'normal'
  /** Ya es una máquina de este negocio. */
  yaConectada: boolean
}

export interface Maquina {
  id: string
  /** Con el que la ve el cajero: "Caja 1". */
  nombre: string
  proveedor: ProveedorDeMaquina
  serial: string
  conexionId: string
  sucursalId: string | null
  /** La cuenta de caja donde entra lo que cobra ("Mercado Pago por cobrar"). La crea el backend. */
  cuentaId: string | null
  activa: boolean
}

export interface MaquinaNueva {
  conexionId: string
  serial: string
  nombre: string
  sucursalId: string
}

/** Editar, apagar o encender: cada campo que no viene queda como estaba. */
export interface CambiosDeMaquina {
  nombre?: string
  sucursalId?: string
  activa?: boolean
}

/**
 * Lo que contesta "Probar". Mercado Pago confirma al tiro que la máquina existe
 * y está en modo integrado; TUU manda un cobro de prueba y devuelve el intento
 * para seguirlo mientras el dueño lo rechaza en la máquina.
 */
export interface ResultadoDeLaPrueba {
  ok: boolean
  detalle: string
  intentoId?: string | null
}

/** §13.3. `sin_respuesta` llega con el paquete P1; antes de eso no aparece. */
export type EstadoDelCobro =
  | 'pendiente'
  | 'en_terminal'
  | 'sin_respuesta'
  | 'aprobado'
  | 'rechazado'
  | 'cancelado'
  | 'expirado'

/** Lo que esta pantalla lee de un cobro: solo lo que necesita para seguir la prueba. */
export interface CobroSeguido {
  id: string
  estado: EstadoDelCobro | string
  /** Ya traducido por el servidor, nunca el texto crudo del proveedor. */
  motivo?: string | null
  dondeCancelar?: 'aqui' | 'en_la_maquina' | null
}

/** El código con el que el proveedor dice que no acepta la credencial pegada. */
export const CREDENCIAL_RECHAZADA = 'CREDENCIAL_RECHAZADA'

/**
 * UN 401 QUE ES DE LA SESIÓN DE HIGESTIO Y NO DE LA CREDENCIAL PEGADA.
 *
 * Guardar la credencial es el único pedido donde un 401 puede querer decir dos
 * cosas: que venció la sesión de quien está en la pantalla, o que el proveedor
 * no aceptó la credencial. Se distinguen por el código del cuerpo, que es
 * contrato; el texto no.
 */
export function esLaSesionYNoLaCredencial(error: unknown): boolean {
  const { status, codigo } = detalleDelError(error)
  return status === 401 && codigo !== CREDENCIAL_RECHAZADA
}

export const maquinasApi = {
  proveedores: () => http.get<ProveedorParaConectar[]>(RUTAS_DE_MAQUINAS.proveedores),
  conexiones: () => http.get<ConexionDeMaquinas[]>(RUTAS_DE_MAQUINAS.conexiones),
  /**
   * La dirección de Mercado Pago a la que hay que ir. El origen viaja para que la
   * vuelta caiga en el mismo subdominio desde el que se apretó el botón; si el
   * backend lo toma del encabezado `Origin`, este campo se descarta solo.
   */
  autorizarMercadoPago: (origen: string) =>
    http.post<{ url: string }>(RUTAS_DE_MAQUINAS.autorizarMercadoPago, { origen }),
  /** Guarda la API key cifrada. Es una por negocio: pegarla de nuevo la reemplaza. */
  conectarTuu: (apiKey: string) => http.post<{ id: string }>(RUTAS_DE_MAQUINAS.conexionTuu, { apiKey }),
  /**
   * CONECTA PEGANDO LA CREDENCIAL DE LA CUENTA (Mercado Pago o TUU). Se guarda
   * cifrada y no vuelve a salir. Pegar dos veces la misma devuelve la conexión
   * que ya estaba.
   *
   * VA SIN EL REINTENTO DE SESIÓN a propósito. El proveedor puede rechazar la
   * credencial con un 401, y por la puerta normal ese 401 cierra la sesión y
   * manda al login: el dueño perdía lo que acababa de pegar por escribir mal una
   * letra. Cuando el 401 sí es de la sesión (viene sin el código de la regla) se
   * repite por la puerta normal, que la renueva; repetir no crea nada, porque el
   * pedido anterior no llegó a guardar.
   */
  conectarConCredencial: async (proveedor: string, credencial: string) => {
    const ruta = RUTAS_DE_MAQUINAS.conexionPorCredencial(proveedor)
    try {
      return await api<{ id: string }>(ruta, { method: 'POST', body: JSON.stringify({ credencial }) }, false)
    } catch (e) {
      if (esLaSesionYNoLaCredencial(e)) return http.post<{ id: string }>(ruta, { credencial })
      throw e
    }
  },
  /** Baja lógica: sus máquinas se apagan y dejan de cobrar. */
  desconectar: (conexionId: string) => http.del<void>(RUTAS_DE_MAQUINAS.conexion(conexionId)),
  disponibles: (conexionId: string) =>
    http.get<MaquinaDisponible[]>(RUTAS_DE_MAQUINAS.maquinasDisponibles(conexionId)),
  pasarAModoIntegrado: (conexionId: string, serial: string) =>
    http.post<{ reiniciar: boolean }>(RUTAS_DE_MAQUINAS.modoIntegrado(conexionId, serial)),
  listar: () => http.get<Maquina[]>(RUTAS_DE_MAQUINAS.terminales),
  crear: (maquina: MaquinaNueva) => http.post<{ id: string }>(RUTAS_DE_MAQUINAS.terminales, maquina),
  cambiar: (id: string, cambios: CambiosDeMaquina) => http.patch<void>(RUTAS_DE_MAQUINAS.terminal(id), cambios),
  probar: (id: string) => http.post<ResultadoDeLaPrueba>(RUTAS_DE_MAQUINAS.prueba(id)),
  seguirCobro: (intentoId: string) => http.get<CobroSeguido>(RUTAS_DE_MAQUINAS.cobro(intentoId)),
  /** Getnet o Transbank, de un toque: no hay credencial, la máquina la habla el agente. Una por proveedor. */
  conectarPorElAgente: (proveedor: 'getnet' | 'transbank') => http.post<{ id: string }>(RUTAS_DE_MAQUINAS.conexionPorElAgente(proveedor)),
  /** El agente registrado en el local de la sesión, o null. */
  agente: () => http.get<{ agente: { agenteId: string | null; llaveCobros: string; guardadoEn: string } | null }>(RUTAS_DE_MAQUINAS.agente),
  /** Registra la llave pública con que el agente de este computador firma los cobros. Solo un administrador. */
  registrarAgente: (datos: { llaveCobros: string; agenteId: string | null }) => http.put<{ guardadoEn: string }>(RUTAS_DE_MAQUINAS.agente, datos),
}
