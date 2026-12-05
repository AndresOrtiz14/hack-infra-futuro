import { http } from './client'

export type TipoPromocion = 'llevando' | 'porcentaje' | 'combo'

/** Un producto del combo y cuántas unidades suyas hacen falta. */
export interface ItemDeCombo {
  productoId: string
  cantidad: number
}

export interface Promocion {
  id: string
  /** `null` en los combos (son varios productos) y en las de una categoría. */
  productoId: string | null
  /**
   * La categoría entera de una promo por cantidad: "cualquier lata, 3 por
   * $3.000". `null` o ausente (un servidor de antes) = es de un producto.
   */
  categoria?: string | null
  /** Qué lleva el combo. Vacío en los otros tipos. */
  items: ItemDeCombo[]
  /** Lo que ve el cliente: "Llevando 3, $1.000". */
  nombre: string
  tipo: TipoPromocion
  /** Cuántas hay que llevar. Solo en 'llevando'. */
  cantidad: number | null
  /** Lo que se paga por esas unidades. Solo en 'llevando'. */
  precio: number | null
  /** De 1 a 100. Solo en 'porcentaje'. */
  porcentaje: number | null
  desde: string | null
  hasta: string | null
  activa: boolean
  /** `true` si está corriendo AHORA: activa y dentro de fecha. */
  vigente: boolean
}

export interface CrearPromocionInput {
  /** No va en los combos ni en las de una categoría. */
  productoId?: string
  /** La categoría entera, en vez de un producto. Solo en 'llevando'. */
  categoria?: string
  /** Qué lleva el combo: al menos dos productos distintos. */
  items?: ItemDeCombo[]
  nombre: string
  tipo: TipoPromocion
  cantidad?: number
  precio?: number
  porcentaje?: number
  desde?: string
  hasta?: string
}

export const promocionesApi = {
  listar: () => http.get<Promocion[]>('/promociones'),
  /** Solo las que corren hoy, para Vender: las lee también el que no administra promociones. */
  vigentes: () => http.get<Promocion[]>('/promociones/vigentes'),
  /** `clave`: la de un administrador, si la promo rebaja más de la mitad (#29). */
  crear: (input: CrearPromocionInput & { clave?: string }) => http.post<{ id: string }>('/promociones', input),
  /** Se apaga y se prende: la del 18 vuelve el año que viene. Prender una de más de la mitad pide la clave. */
  cambiarEstado: (id: string, activa: boolean, clave?: string) =>
    http.patch(`/promociones/${id}/estado`, clave ? { activa, clave } : { activa }),
  /** La que se cargó mal no vuelve: apagarla solo la deja estorbando en la lista. */
  borrar: (id: string) => http.del(`/promociones/${id}`),
}
