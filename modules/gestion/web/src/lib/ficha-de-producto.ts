/**
 * QUÉ SE VE Y QUÉ SE PLIEGA EN LA FICHA DEL PRODUCTO.
 *
 * La ficha llegó a tener dieciocho campos, y de los 386 productos del
 * minimarket ninguno tenía marca, categoría, ubicación, mínimo de venta ni
 * precio por cantidad. Con todo desplegado, corregir un precio obligaba a
 * bajar media pantalla para encontrar el botón Guardar, que es lo que se hace
 * veinte veces al día.
 *
 * Entonces arriba queda lo del día (nombre, precio, costo, código, unidad,
 * IVA y el aviso de stock) y lo demás se pliega en "Más datos". Plegado no es
 * escondido: el bloque se abre solo cuando el producto ya tiene algo cargado
 * ahí, así el que sí los usa no tiene que acordarse de ir a buscarlos.
 */

/** Lo que la ficha necesita saber del producto para decidir si abre "Más datos". */
export interface ProductoParaPlegar {
  marca?: string | null
  categoria?: string | null
  minimoDeVenta?: number | null
  ubicacion?: string | null
  escalonesDePrecio?: Array<{ desde: number; precio: number }> | null
  presentacion?: string | null
  unidadAlternativa?: string | null
  codigosAlternativos?: string[] | null
  sku?: string | null
  depositoEnvase?: number | null
  presentaciones?: unknown[] | null
}

/** Los campos que van plegados en "Más datos". */
export const CAMPOS_PLEGADOS = [
  'marca',
  'categoria',
  'minimoDeVenta',
  'ubicacion',
  'escalonesDePrecio',
  'presentacion',
  'unidadAlternativa',
  'codigosAlternativos',
  'sku',
  'depositoEnvase',
  'presentaciones',
] as const

export type CampoPlegado = (typeof CAMPOS_PLEGADOS)[number]

function conTexto(valor?: string | null): boolean {
  return typeof valor === 'string' && valor.trim() !== ''
}

/**
 * Un mínimo de venta en 0 es lo mismo que no tenerlo: el producto se vende de
 * a uno igual. Por eso no cuenta como dato cargado.
 */
function conNumero(valor?: number | null): boolean {
  return typeof valor === 'number' && Number.isFinite(valor) && valor > 0
}

/** Cuáles de los campos plegados ya tienen algo cargado en este producto. */
export function camposPlegadosConDatos(
  producto: ProductoParaPlegar | null | undefined,
): CampoPlegado[] {
  if (!producto) return []
  const cargados: CampoPlegado[] = []
  if (conTexto(producto.marca)) cargados.push('marca')
  if (conTexto(producto.categoria)) cargados.push('categoria')
  if (conNumero(producto.minimoDeVenta)) cargados.push('minimoDeVenta')
  if (conTexto(producto.ubicacion)) cargados.push('ubicacion')
  if ((producto.escalonesDePrecio ?? []).length > 0) cargados.push('escalonesDePrecio')
  if (conTexto(producto.presentacion)) cargados.push('presentacion')
  if (conTexto(producto.unidadAlternativa)) cargados.push('unidadAlternativa')
  if ((producto.codigosAlternativos ?? []).length > 0) cargados.push('codigosAlternativos')
  if (conTexto(producto.sku)) cargados.push('sku')
  if (conNumero(producto.depositoEnvase)) cargados.push('depositoEnvase')
  if ((producto.presentaciones ?? []).length > 0) cargados.push('presentaciones')
  return cargados
}

/**
 * Si el bloque "Más datos" arranca abierto. Abre en cuanto el producto tenga
 * cargado cualquiera de esos campos: al que los usa no se le esconde nada.
 */
export function abreMasDatos(producto: ProductoParaPlegar | null | undefined): boolean {
  return camposPlegadosConDatos(producto).length > 0
}

/** Lo que se escribió en "Cargar productos", tal cual está en los campos. */
export interface FormularioDeProductoNuevo {
  nombre: string
  precio: string
  tasaIva: '19' | '0'
  codigo: string
  costo: string
  categoria: string
  /** Cómo se vende: 'un', 'kg', 'lt'... */
  unidad: string
  /** Bebida alcohólica. Ya no se pregunta en la ficha (el horario salió el 24-10-2026); llega por la planilla. */
  esAlcohol?: boolean
  /** El impuesto a las bebidas. '' o ausente: no paga. */
  codigoIla?: '24' | '25' | '26' | '27' | '271' | ''
}

/**
 * EL PRODUCTO NUEVO NACE CON SU UNIDAD. Antes la carga no la mandaba y todo
 * nacía "por unidad": el jamón no aceptaba 0,350 kg en la caja hasta que alguien
 * se acordaba de editarlo. La unidad se elige al crearlo, como en la ficha.
 */
export function productoNuevoParaCrear(f: FormularioDeProductoNuevo) {
  return {
    nombre: f.nombre.trim(),
    precio: Number(f.precio),
    tasaIva: f.tasaIva,
    codigo: f.codigo.trim() || undefined,
    costo: f.costo ? Number(f.costo) : undefined,
    categoria: f.categoria.trim() || undefined,
    unidad: f.unidad.trim() || 'un',
    // Solo cuando se marcó: el producto nace sin alcohol, como siempre.
    esAlcohol: f.esAlcohol === true ? true : undefined,
    // Solo cuando se eligió: el producto nace sin impuesto a las bebidas.
    codigoIla: f.codigoIla ? f.codigoIla : undefined,
  }
}
