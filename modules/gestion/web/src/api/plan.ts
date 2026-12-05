import { http } from './client'
import type { AdicionalesDelNegocio } from './sucursales'

/**
 * EL PLAN DEL NEGOCIO, EN UNA CONSULTA LIVIANA (PRD del onboarding, O2-RF6).
 *
 * La pide el aviso de arriba de todas las pantallas, así que la ven todos los
 * usuarios del negocio y no exige ningún módulo. Es distinta de
 * `/tenants/consumo` (en `sucursales.ts`), que dice cuánto se lleva usado de
 * cada tope y es cosa del que configura.
 *
 * Si el backend cambia un nombre, se cambia acá y en ningún otro lado.
 */

/**
 * LOS PLANES QUE EXISTEN. Desde el 08-11-2026 se vende uno solo, con todo; su
 * código sigue siendo 'inicio' y su nombre visible es "HiGestio".
 *
 * 'pro' sigue acá aunque ya no se venda (Danilo lo sacó de la oferta el
 * 15-09-2026): un negocio que ya quedó en Pro tiene que seguir leyéndose sin
 * romperse. 'pyme' se deja solo para leer lo que todavía lo nombre (un cobro
 * viejo, o el rato del despliegue): es el plan único. Lo que se OFRECE es
 * `PLANES_EN_VENTA`.
 */
export type CodigoDePlan = 'inicio' | 'pyme' | 'pro'

/** `solo_lectura` es el "modo consulta": mira y baja todo, no vende. */
export type EstadoDelNegocio = 'trial' | 'activo' | 'solo_lectura' | 'suspendido'

/** `en_pausa`: pagó, no renovó y lleva 15 días o más: solo puede vender (02-11-2026). */
export type AvisoDelPlan = 'por_vencer' | 'en_gracia' | 'en_pausa' | 'vencido' | 'suspendido' | 'cobro_fallido'

/** `apagada` mientras GESTIO no tenga cuenta en Flow; `simulada` en desarrollo. */
export type ModoDePasarela = 'flow' | 'simulada' | 'apagada'

export type EstadoDeSuscripcion = 'pendiente' | 'activa' | 'cancelada' | 'con_problemas'

/** Cada cuánto se paga el plan: todos los meses, o una vez al año (desde el 11-10-2026). */
export type Periodicidad = 'mensual' | 'anual'

export interface SuscripcionDelPlan {
  estado: EstadoDeSuscripcion
  /**
   * Cada cuánto cobra. Opcional porque un backend anterior al 11-10-2026 no lo
   * manda, y ahí todo era mensual.
   */
  periodicidad?: Periodicidad
  /** Solo marca y últimos 4: la tarjeta la guarda la pasarela, nunca nosotros. */
  tarjeta: { marca: string; ultimos4: string } | null
  /** ISO. */
  proximoCobro: string | null
  /** ISO. Hasta cuándo va (o fue) el mes gratis del anual; `null` si nunca lo usó. */
  mesGratisHasta?: string | null
}

export interface MiPlan {
  plan: CodigoDePlan
  estado: EstadoDelNegocio
  /** ISO. */
  pruebaHasta: string | null
  /** ISO. `null` en un negocio activo es "no vence nunca" (don Claudio, D6). */
  pagadoHasta: string | null
  /** ISO. Hasta cuándo puede vender sin pagar: el fin más los días de gracia (30 si pagó, 3 en prueba). */
  graciaHasta: string | null
  /**
   * ISO. Desde cuándo, sin pagar, solo puede vender (lo pagado más 15 días).
   * `null` en prueba. Opcional: un backend anterior al 02-11-2026 no lo manda.
   */
  pausaDesde?: string | null
  /** Hasta `pruebaHasta` o `pagadoHasta`. */
  diasRestantes: number | null
  /** Si puede vender, cobrar y emitir. Es lo que manda el bloqueo del POS. */
  puedeOperar: boolean
  /** Puede vender, emitir y cobrar, pero lo demás espera el pago. Opcional por lo mismo que `pausaDesde`. */
  soloVender?: boolean
  aviso: AvisoDelPlan | null
  /**
   * Pesos, IVA incluido. El monto que se cobra sale del backend, no de acá.
   * Trae solo el plan que se vende: el de uno que ya no se ofrece (Pro) no
   * viene, y la pantalla no puede suponer que está.
   */
  precios: Partial<Record<CodigoDePlan, number>>
  /**
   * Lo mismo pagado por año: diez meses por doce. Opcional por lo mismo que
   * `periodicidad`: sin él, la pantalla no ofrece el anual.
   */
  preciosAnuales?: Partial<Record<CodigoDePlan, number>>
  /**
   * ISO. Si hoy pagara por año, hasta cuándo le tocaría el mes gratis, o sea el
   * día de su primer cobro. `null` si no le toca (ya activó un plan, o ya lo usó).
   */
  mesGratisDelAnualHasta?: string | null
  pasarela: ModoDePasarela
  suscripcion: SuscripcionDelPlan | null
}

/**
 * CON QUÉ SE PAGÓ UN COBRO DEL PLAN: la pasarela (`flow`, y `simulada` en
 * desarrollo) o el medio con que se pagó, cuando lo anotamos a mano.
 */
export type MedioDelCobro = 'flow' | 'simulada' | 'transferencia' | 'efectivo' | 'otro'

/** Un cobro del plan que ya se le hizo al negocio. */
export interface PagoDelPlan {
  /** ISO. Cuándo se cobró. */
  fecha: string
  /** Pesos, IVA incluido. */
  monto: number
  plan: CodigoDePlan
  medio: MedioDelCobro
  /** Qué se cobró. En `Adicionales`, `plan` sigue siendo el del negocio. Sin el campo (backend de antes), `Plan`. */
  concepto?: 'Plan' | 'Adicionales'
  /** ISO. El tramo que cubrió el cobro. */
  periodoDesde: string
  periodoHasta: string
}

/** Lo que contesta el backend al dejar las cantidades de adicionales. */
export interface AdicionalesCambiados {
  adicionales: AdicionalesDelNegocio
  adicionalesProximos: AdicionalesDelNegocio | null
  /** ISO. */
  adicionalesBajanEl: string | null
  montoMensualDeAdicionales: number
  /** Lo que se le cobró a la tarjeta por este cambio. Cero si no hubo cargo. */
  cobradoAhora: number
}

export const miPlanApi = {
  consultar: () => http.get<MiPlan>('/tenants/mi-plan'),
  /**
   * LOS COBROS QUE YA SE LE HICIERON AL NEGOCIO, del más nuevo al más viejo.
   * Solo para administradores (al resto el backend responde 403): es la plata
   * del dueño. La pide la pestaña Plan.
   */
  pagos: () => http.get<{ pagos: PagoDelPlan[] }>('/tenants/mis-pagos'),
  /**
   * DEJA LAS CANTIDADES DE ADICIONALES. Solo administradores. Si el total sube,
   * cobra altiro lo proporcional; si baja, rige cuando termine lo pagado. El
   * monto no viaja desde acá: lo calcula el backend.
   */
  cambiarAdicionales: ({ sucursales, usuarios, packs }: AdicionalesDelNegocio) =>
    http.put<AdicionalesCambiados>('/suscripcion/adicionales', { sucursales, usuarios, packs }),
}

/** Todos los planes que un negocio puede tener hoy, incluido el que ya no se vende. */
export const PLANES_QUE_EXISTEN: readonly CodigoDePlan[] = ['inicio', 'pyme', 'pro']

/**
 * LOS PLANES QUE SE VENDEN. Todo lo que ofrece o deja elegir un plan usa estos
 * y solo estos: pagar con tarjeta y los selectores de la consola. Desde el
 * 08-11-2026 es uno solo.
 */
export const PLANES_EN_VENTA = ['inicio'] as const satisfies readonly CodigoDePlan[]

export type PlanEnVenta = (typeof PLANES_EN_VENTA)[number]

/** EL PLAN ÚNICO: el que se paga, el que se ofrece y al que va a dar todo lo demás. */
export const PLAN_UNICO: PlanEnVenta = 'inicio'

/** ¿Ese código es de un plan que se vende hoy? */
export function seVende(codigo: string | null | undefined): codigo is PlanEnVenta {
  return (PLANES_EN_VENTA as readonly string[]).includes(codigo ?? '')
}

export const NOMBRE_DEL_PLAN: Record<CodigoDePlan, string> = {
  inicio: 'HiGestio',
  // Igual que el backend: lo que todavía diga 'pyme' es el plan único.
  pyme: 'HiGestio',
  pro: 'Pro',
}

/** El nombre de un código que puede venir con cualquier cosa. */
export function nombreDelPlan(codigo: string): string {
  return (NOMBRE_DEL_PLAN as Record<string, string>)[codigo] ?? codigo
}

/**
 * ¿QUEDÓ EN UN PLAN QUE YA NO SE OFRECE? Solo Pro. Un código que no conocemos no
 * se da por retirado, y 'pyme' no lo está: es el plan único con otro nombre.
 */
export function planRetirado(codigo: string): boolean {
  return (PLANES_QUE_EXISTEN as readonly string[]).includes(codigo) && !seVende(codigo) && codigo !== 'pyme'
}

/**
 * EL PLAN DE UN NEGOCIO, COMO SE MUESTRA. El que ya no se vende lo dice: un
 * negocio que quedó en Pro ve "Pro (ya no se ofrece)", para que nadie crea que
 * se lo pueden volver a contratar.
 */
export function nombreParaMostrar(codigo: string): string {
  return planRetirado(codigo) ? `${nombreDelPlan(codigo)} (ya no se ofrece)` : nombreDelPlan(codigo)
}

/** El precio de un plan, si el backend lo mandó. Nunca inventa un $0. */
export function precioDelPlan(
  precios: MiPlan['precios'] | MiPlan['preciosAnuales'] | null | undefined,
  codigo: string,
): number | null {
  const precio = (precios as Record<string, number | undefined> | null | undefined)?.[codigo]
  return typeof precio === 'number' && Number.isFinite(precio) ? precio : null
}
