import { http } from './client'

export interface Sucursal {
  id: string
  nombre: string
  codigoSii: string | null
  direccion: string | null
  /**
   * La comuna del local: con la dirección, va en las boletas y facturas que
   * salen de este local. Opcional: un servidor anterior no la manda.
   */
  comuna?: string | null
  /** C5: "HH:MM" hora chilena; null = sin recordatorio de cierre para este local. */
  horaDeCierre?: string | null
  /** El local donde quedó parado todo lo anterior a las sucursales. No se cierra. */
  esCasaMatriz: boolean
  activa: boolean
}

/** En qué local está parada la sesión y entre cuáles puede moverse. */
export interface LocalActivo {
  alcance: 'una' | 'consolidado'
  sucursalId: string | null
  /**
   * `false` para el vendedor con local asignado: está atado al suyo y ofrecerle
   * un selector sería ofrecerle un error.
   */
  puedeElegir: boolean
  /**
   * Si puede mirar «Todos los locales»: el administrador sin local. Quien
   * trabaja en varios locales elige entre los suyos, pero no ve todos
   * (24-10-2026). Opcional: un servidor anterior no lo manda (ahí elegir y ver
   * todos iban juntos).
   */
  puedeVerTodos?: boolean
  disponibles: Sucursal[]
  /**
   * No es administrador, nadie le asignó un local y el negocio tiene más de
   * uno: trabaja en el local principal mientras tanto. Opcional: un servidor
   * anterior no lo manda.
   */
  localPorAsignar?: boolean
  /**
   * El local que mandó este navegador no es un local abierto del negocio (es
   * de otra empresa que se usó acá antes, o ya se cerró), y por eso el
   * servidor lo dejó en todos los locales. Hay que olvidarlo. Opcional: un
   * servidor anterior no lo manda.
   */
  localNoValido?: boolean
}

export const sucursalesApi = {
  listar: () => http.get<Sucursal[]>('/sucursales'),
  activa: () => http.get<LocalActivo>('/sucursales/activa'),
  abrir: (body: { nombre: string; codigoSii?: string | null; direccion?: string | null; comuna?: string | null }) =>
    http.post<{ id: string }>('/sucursales', body),
  corregir: (
    id: string,
    body: {
      nombre?: string
      codigoSii?: string | null
      direccion?: string | null
      comuna?: string | null
      horaDeCierre?: string | null
      /**
       * La clave de un administrador: cambiar el código SII la pide a quien no
       * lo es (CODIGO_SII_PIDE_CLAVE, 24-10-2026). Un servidor de antes la ignora.
       */
      claveAdmin?: string
    },
  ) => http.patch<void>(`/sucursales/${id}`, body),
  /**
   * `aunConStock`: ya se le avisó que quedaba mercadería (el servidor responde
   * SUCURSAL_CON_STOCK) y lo cierra igual. `aunConPlata` (24-10-2026): lo
   * mismo con la plata de su caja (SUCURSAL_CON_PLATA_EN_CAJA). Un servidor de
   * antes los ignora.
   */
  cerrar: (id: string, confirmado: boolean | { aunConStock?: boolean; aunConPlata?: boolean } = false) => {
    const cuerpo = typeof confirmado === 'boolean' ? (confirmado ? { aunConStock: true } : {}) : confirmado
    return http.patch<void>(`/sucursales/${id}/cerrar`, Object.keys(cuerpo).length > 0 ? cuerpo : undefined)
  },
  reabrir: (id: string) => http.patch<void>(`/sucursales/${id}/abrir`),
}

/** Un tope del plan y cuánto se lleva usado. `tope: null` es "sin tope". */
export interface UsoContraTope {
  usado: number
  tope: number | null
}

/** Cuántos de cada adicional tiene el negocio. */
export interface AdicionalesDelNegocio {
  sucursales: number
  usuarios: number
  packs: number
}

/** Cuánto cuesta cada adicional al mes, con IVA. El monto sale siempre del backend. */
export interface PreciosAdicionales {
  sucursal: number
  usuario: number
  packDeUsuarios: number
}

export interface PlanYConsumo {
  plan: string
  usuarios: UsoContraTope
  locales: UsoContraTope
  /**
   * Lo que el negocio sumó al plan (08-11-2026), lo que le cuesta al mes y el
   * precio de cada cosa. Los topes de `usuarios` y `locales` ya vienen con esto
   * sumado. Opcionales: un backend anterior no los manda.
   */
  adicionales?: AdicionalesDelNegocio
  /** Con lo que queda cuando se termine lo pagado, si sacó algo. `null` si no hay baja programada. */
  adicionalesProximos?: AdicionalesDelNegocio | null
  /** ISO. Desde qué día rige `adicionalesProximos`. */
  adicionalesBajanEl?: string | null
  montoMensualDeAdicionales?: number
  preciosAdicionales?: PreciosAdicionales
  documentosDelMes: number
  /** Si todavía está probando. */
  enPrueba: boolean
  /** ISO. Cuándo se le termina la prueba, o `null` si ya contrató. */
  pruebaHasta: string | null
}

export const planApi = {
  consumo: () => http.get<PlanYConsumo>('/tenants/consumo'),
}
