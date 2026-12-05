import { http } from './client'
import { nuevaClaveDeIntento } from './clave-de-intento'
import type { AvisoDelPlan, CodigoDePlan, EstadoDeSuscripcion, EstadoDelNegocio, PlanEnVenta } from './plan'
import type { AdicionalesDelNegocio } from './sucursales'

/**
 * LA CONSOLA DE LA PLATAFORMA (PRD del onboarding, O4).
 *
 * Es lo único del front que CRUZA NEGOCIOS a propósito: lo usan Danilo y
 * Moisés para ver quién se registró, quién paga y quién está por vencer, y
 * para activar o extender a mano sin entrar a la base. Quién es plataforma lo
 * decide el backend con `PLATAFORMA_USUARIOS`; acá solo se pregunta.
 *
 * Los nombres y las formas son los del backend (B2, `plataforma.controller.ts`
 * y `listar-negocios-de-la-plataforma.use-case.ts`). Si cambian, se cambian acá.
 */

export type MedioDePagoManual = 'transferencia' | 'efectivo' | 'otro'

/** 409 de `extenderPrueba` para el que ya no está en prueba: sus días se dan registrando un pago. */
export const PRUEBA_NO_SE_EXTIENDE = 'PRUEBA_NO_SE_EXTIENDE'

export interface SuscripcionDeUnNegocio {
  estado: EstadoDeSuscripcion
  tarjeta: { marca: string; ultimos4: string } | null
  proximoCobro: string | null
}

/** Una fila de `GET /plataforma/negocios` (O4-RF3), con los nombres exactos del backend. */
export interface NegocioDeLaPlataforma {
  id: string
  nombre: string
  subdominio: string
  rubro: string
  plan: string
  estado: EstadoDelNegocio
  /** ISO. */
  creadoEl: string
  /** ISO. `null` si está activo: ahí la fecha de prueba ya no dice nada. */
  pruebaHasta: string | null
  pagadoHasta: string | null
  productos: number
  /** Ventas que salieron del borrador. */
  ventas: number
  ultimaVenta: string | null
  /** El de los datos del negocio o, si no hay, el del administrador. */
  correoDueno: string | null
  correoConfirmado: boolean
  suscripcion: SuscripcionDeUnNegocio | null
  /** El mismo aviso que ve el negocio en mi-plan: la regla es una sola, la del backend. */
  aviso: AvisoDelPlan | null
  /** Días de calendario hasta la prueba o lo pagado: 0 es hoy, negativo si ya pasó. */
  diasRestantes: number | null
  /**
   * EL ÚLTIMO COBRO QUE SÍ SALIÓ, sea de la tarjeta o anotado a mano.
   * `cubreHasta` es hasta cuándo lo dejó pagado: si después la tarjeta rebotó,
   * ese es el día desde el que el negocio no está pagando.
   */
  ultimoCobro: { fecha: string; monto: number; plan: string; cubreHasta: string } | null
  /** Hasta cuándo puede seguir vendiendo sin pagar: lo que vence más la gracia. */
  graciaHasta: string | null
  /**
   * Lo que tiene sumado al plan hoy (#157). Opcional: el servidor de antes no
   * lo manda, y sin él la consola no sabe cuántos tiene.
   */
  adicionales?: AdicionalesDelNegocio | null
}

/**
 * LO QUE CONTESTA `GET /plataforma/pasarela`: si las llaves de la pasarela
 * firman bien, sin cobrarle a nadie.
 *
 * `llavesFirman` es `null` cuando no hay llaves que comprobar (la pasarela
 * apagada y la simulada no hablan con nadie). NUNCA trae las llaves.
 */
export interface ComoQuedoLaPasarela {
  pasarela: 'flow' | 'simulada' | 'apagada'
  llavesFirman: boolean | null
  ambiente: 'sandbox' | 'produccion' | null
  detalle: string
}

/** Lo que se anota de un pago que llegó por fuera de la tarjeta (O4-RF4). */
export interface PagoManual {
  /** Solo uno que se venda: el pago deja al negocio en este plan. */
  plan: PlanEnVenta
  /** De 1 a 36. */
  meses: number
  /** Pesos que entraron de verdad, IVA incluido. Puede ser 0: días de cortesía. */
  monto: number
  medio: MedioDePagoManual
  nota?: string
}

/** Lo que responde `POST /plataforma/negocios/:id/pagos` (201). */
export interface PagoRegistrado {
  /** `ya_estaba`: ese intento ya se había anotado y no se tocó nada. No es un error. */
  resultado: 'registrado' | 'ya_estaba'
  pagoId: string
  tenantId: string
  /** Cómo quedó el negocio (en `ya_estaba`, cómo está hoy). */
  plan: CodigoDePlan | null
  estado: EstadoDelNegocio | null
  pagadoHasta: string | null
  periodoDesde: string
  periodoHasta: string
}

/**
 * UN INTENTO DE REGISTRAR UN PAGO A MANO.
 *
 * El backend es idempotente por `referencia`: si el mismo intento llega dos
 * veces, contesta `ya_estaba` y anota un solo pago. Para que eso sirva, la
 * referencia nace UNA vez, cuando se abre el diálogo, y viaja igual en cada
 * envío de ese intento: el doble clic y el reintento después de un corte de
 * red mandan la misma. Generarla en cada clic sería lo mismo que no mandarla.
 * Abrir el diálogo de nuevo es otro intento, con otra referencia.
 *
 * Y LO PRIMERO QUE SE ENVÍA QUEDA FIJO. El backend reconoce el pago repetido
 * por la referencia JUNTO con el medio: si el primer envío llegó pero la
 * respuesta se perdió, y la persona cambia el medio antes de reintentar, el
 * backend lo toma como otro pago y anota dos. Por eso, desde el primer envío,
 * cada reintento manda exactamente lo mismo (negocio, plan, meses, monto,
 * medio y nota), le pase la pantalla lo que le pase. Para cambiar algo se
 * cierra el diálogo y se abre otro intento.
 */
export interface IntentoDePago {
  /** Entre 8 y 100 caracteres, como la pide el backend. */
  readonly referencia: string
  /** Lo que se mandó la primera vez, o `null` si todavía no se mandó nada. */
  readonly enviado: { negocioId: string; pago: PagoManual } | null
  registrar: (negocioId: string, pago: PagoManual) => Promise<PagoRegistrado>
}

export function nuevoIntentoDePago(
  generar: () => string = () => nuevaClaveDeIntento('pago-del-plan'),
): IntentoDePago {
  const referencia = generar()
  let enviado: { negocioId: string; pago: PagoManual } | null = null
  return {
    referencia,
    get enviado() {
      return enviado
    },
    registrar(negocioId, pago) {
      enviado ??= { negocioId, pago: { ...pago } }
      return http.post<PagoRegistrado>(`${rutaDelNegocio(enviado.negocioId)}/pagos`, {
        ...enviado.pago,
        referencia,
      })
    },
  }
}

/**
 * Lo que responde `POST /plataforma/negocios/:id/clave-del-dueno` (#147): con
 * qué entra el dueño y la clave nueva, al azar. La clave viene UNA vez: el
 * servidor no la guarda en claro y no hay cómo volver a verla.
 */
export interface ClaveRepuesta {
  usuario: string
  nombre: string
  clave: string
}

/** ¿La respuesta de `/plataforma/yo` dice que sí? El backend contesta `{ usuarioId, plataforma: true }`. */
export function esDeLaPlataforma(respuesta: unknown): boolean {
  return (
    typeof respuesta === 'object' &&
    respuesta !== null &&
    (respuesta as { plataforma?: unknown }).plataforma === true
  )
}

const rutaDelNegocio = (id: string) => `/plataforma/negocios/${encodeURIComponent(id)}`

export const plataformaApi = {
  /**
   * ¿El usuario de la sesión es plataforma? 200 `{ usuarioId, plataforma: true }`
   * o 403. Cualquier otra cosa (un 404 si todavía no existe, sin conexión)
   * cuenta como "no": la entrada del menú no aparece y no se rompe nada.
   */
  soyPlataforma: async (): Promise<boolean> => {
    try {
      return esDeLaPlataforma(await http.get<unknown>('/plataforma/yo'))
    } catch {
      return false
    }
  },
  /** Del más nuevo al más viejo. */
  negocios: () => http.get<NegocioDeLaPlataforma[]>('/plataforma/negocios'),
  /**
   * Prueba la pasarela: DE SOLO LECTURA. No crea clientes, no crea planes y no
   * le cobra a nadie; solo le pregunta a Flow por algo inofensivo para saber si
   * las llaves firman.
   */
  probarPasarela: () => http.get<ComoQuedoLaPasarela>('/plataforma/pasarela'),
  /**
   * Extiende la prueba desde el mayor entre hoy y el fin actual (O4-RF5). Al
   * que ya no está en prueba responde 409 `PRUEBA_NO_SE_EXTIENDE`.
   */
  extenderPrueba: (id: string, dias: number) =>
    http.patch<{ estado: EstadoDelNegocio; pruebaHasta: string } | undefined>(`${rutaDelNegocio(id)}/prueba`, { dias }),
  suspender: (id: string) => http.post<{ estado: EstadoDelNegocio } | undefined>(`${rutaDelNegocio(id)}/suspension`),
  /** Vuelve al estado que tenía antes de la suspensión. */
  reactivar: (id: string) => http.del<{ estado: EstadoDelNegocio } | undefined>(`${rutaDelNegocio(id)}/suspension`),
  /** Sin tocar el estado ni las fechas (O4-RF7). */
  cambiarPlan: (id: string, plan: PlanEnVenta) => http.patch<unknown>(`${rutaDelNegocio(id)}/plan`, { plan }),
  /**
   * Le pone al dueño una clave nueva al azar (#147): la de antes deja de servir
   * y se le cierran las sesiones. Queda en la bitácora del negocio.
   */
  reponerClaveDelDueno: (id: string) => http.post<ClaveRepuesta>(`${rutaDelNegocio(id)}/clave-del-dueno`),
  /**
   * Deja al negocio con ESTOS adicionales, sin cobrar (#157): para el que paga
   * por transferencia o no tiene suscripción. Reemplaza los tres números, no
   * suma. Queda en la bitácora del negocio.
   */
  definirAdicionales: (id: string, { sucursales, usuarios, packs }: AdicionalesDelNegocio) =>
    http.patch<AdicionalesDelNegocio>(`${rutaDelNegocio(id)}/adicionales`, { sucursales, usuarios, packs }),
}
