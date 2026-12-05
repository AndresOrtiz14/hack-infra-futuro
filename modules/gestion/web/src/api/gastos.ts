import { http } from './client'

export interface Gasto {
  id: string
  categoriaId: string
  descripcion: string
  monto: number
  fecha: string
  estado: string
  medioPago: string
  /**
   * El local del gasto, o `null` si es General del negocio (no es de ningún
   * local y no se reparte). Un backend anterior no lo manda.
   */
  sucursalId?: string | null
  /** El IVA de su factura, o `null` si no trae factura (24-10-2026). Un backend anterior no lo manda. */
  ivaFactura?: number | null
}

export interface CategoriaGasto {
  id: string
  nombre: string
  activa: boolean
}

export interface RegistrarGastoInput {
  categoriaId: string
  descripcion: string
  monto: number
  fecha: string
  cuentaId: string
  medioPago: string
  /**
   * Solo desde "Todos los locales" y pagando con el banco o una billetera: el
   * local del gasto, o `null` para General del negocio. Con una caja manda el
   * local de esa caja, y parado en un local el servidor lo ignora.
   */
  sucursalId?: string | null
  /** Si trae factura, el IVA que dice (incluido en el monto). Sin esto, sin factura. */
  ivaFactura?: number
}

export const gastosApi = {
  /**
   * Con período, el servidor manda solo esos días (uno anterior manda todo y
   * la pantalla filtra igual).
   */
  listar: (periodo?: { desde: string; hasta: string }) =>
    http.get<Gasto[]>(periodo ? `/gastos?${new URLSearchParams(periodo).toString()}` : '/gastos'),
  /**
   * `claveIdempotencia`: la del intento (ver `intento-de-guardado.ts`). Con la
   * misma clave, el reintento cuando se corta la señal es el mismo gasto.
   */
  registrar: (input: RegistrarGastoInput, claveIdempotencia: string) =>
    http.post<{ id: string }>('/gastos', { ...input, claveIdempotencia }),
  /** El gasto de otro día pide la clave de un administrador. */
  anular: (id: string, clave?: string) => http.patch(`/gastos/${id}/anular`, clave ? { clave } : {}),
  categorias: () => http.get<CategoriaGasto[]>('/categorias-gasto'),
  crearCategoria: (nombre: string) =>
    http.post<{ id: string }>('/categorias-gasto', { nombre }),
  /** Corregir una categoría mal escrita: los gastos ya anotados quedan bajo el nombre nuevo. */
  renombrarCategoria: (id: string, nombre: string) =>
    http.patch(`/categorias-gasto/${id}`, { nombre }),
}
