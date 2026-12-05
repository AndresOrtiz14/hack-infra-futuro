import { http } from './client'
import type { CodigoIla } from '../lib/impuesto-a-las-bebidas'
import type { CambioDeCosto } from '../lib/historial-de-costos'
import { parametrosDeLaTabla, type Orden, type Rangos } from '../lib/orden-y-filtros'

/** Una línea de la receta: qué insumo lleva y cuánto. */
export interface InsumoDeReceta {
  insumoId: string
  nombre: string
  /** Cuánto consume UNA unidad del producto. */
  cantidad: number
  /** En qué unidad está escrita la línea. `null` = la misma del insumo. */
  unidad: string | null
  /** Lo que cuesta una unidad del insumo. `null` si no está cargado. */
  costoUnitario: number | null
  /** Lo que aporta al costo del producto. */
  costo: number | null
}

/** La receta de un producto (GET /productos/:id/receta). */
export interface Receta {
  platoId: string
  insumos: InsumoDeReceta[]
  /** Lo que cuesta armarlo. `null` si a algún insumo le falta el costo. */
  costo: number | null
  /** Cuántos insumos no tienen costo cargado. */
  insumosSinCosto: number
  /**
   * Cuántos insumos están escritos en una unidad que no se puede pasar a la del
   * stock (gramos contra litros). Es OTRO arreglo que cargar el costo: acá hay
   * que corregir la unidad, y decir "falta el costo" manda a mirar donde no es.
   */
  insumosSinConvertir: number
  /** Lo que se cobra, IVA incluido. */
  precio: number
  /** Lo que deja, SIN IVA: el IVA se le debe al SII, no es ganancia. */
  deja: number | null
  margenPct: number | null
}

/**
 * UNA PRESENTACIÓN DEL PRODUCTO: el six-pack, la caja, el saco, la palta de a
 * una. El stock se lleva siempre en la unidad base del producto: vender un
 * six-pack baja seis latas.
 */
export interface Presentacion {
  id: string
  /** "Six-pack", "Caja", "Unidad". */
  nombre: string
  /** Cuánto de la unidad base trae: 6 latas, 0,25 kg. */
  equivalencia: number
  /** El precio cargado, o null si se cobra el de la unidad base por lo que trae. */
  precio: number | null
  /** Lo que de verdad se cobra por una. */
  precioDeVenta: number
  /** Su propio código de barras, o null. */
  codigo: string | null
  /** Todos sus códigos (los que trajo al juntar fichas, también). */
  codigos: string[]
  paraVender: boolean
  paraComprar: boolean
}

/** Lo que manda la ficha de cada presentación. Sin id, es nueva. */
export interface PresentacionParaGuardar {
  id?: string | null
  nombre: string
  equivalencia: number
  precio?: number | null
  /** Ausente no lo toca; null o vacío se lo saca. */
  codigo?: string | null
  paraVender: boolean
  paraComprar: boolean
}

/** Shape de la lista (GET /productos, solo activos). */
export interface Producto {
  id: string
  nombre: string
  codigo: string | null
  /**
   * Los OTROS códigos de barra que encuentran este mismo producto: el envase
   * viejo y el nuevo, el importado y el nacional.
   */
  codigosAlternativos?: string[]
  /** La marca, para saber cuál se mueve y cuál está parada. */
  marca?: string | null
  /** La categoría ("Cervezas", "Confites"): la góndola y el informe. Texto libre. */
  categoria?: string | null
  /** Precio FINAL en CLP (IVA incluido cuando corresponde). */
  precio: number
  /** Costo en CLP; null si no está definido. */
  costo: number | null
  /** '19' o '0' (exento). */
  tasaIva: '19' | '0'
  /** 'un', 'kg', 'lt'... Distinto de 'un' significa que se vende por peso o medida. */
  unidad: string
  /** Umbral de alerta de stock; 0 apaga la alerta. */
  stockMinimo: number
  activo: boolean
  /** Cómo se compra ("Saco de 25 kg"); null = se compra igual que se vende. */
  presentacion?: string | null
  /** Cuántas unidades de venta trae ese bulto. */
  unidadesPorBulto?: number | null
  /** `true` si es bebida alcohólica: sujeta a la restricción horaria de venta. */
  esAlcohol?: boolean
  /** `true` si se arma en el momento: no lleva stock propio (bajan sus insumos, por la receta). */
  sePrepara?: boolean
  /** La segunda forma de venderlo ("unidad"); null = se vende de una sola. */
  unidadAlternativa?: string | null
  /** Lo que se cobra por una. */
  precioUnidadAlternativa?: number | null
  /** Cuánto de la unidad base entra en una (una palta pesa 0,25 kg). */
  equivalenciaUnidadAlternativa?: number | null
  /** La lista mayorista: desde tantas unidades, tanto el precio. */
  escalonesDePrecio?: Array<{ desde: number; precio: number }>
  /** Lo mínimo que se puede llevar; null = de a uno. */
  minimoDeVenta?: number | null
  /** El pasillo o el rack donde está guardado. */
  ubicacion?: string | null
  /**
   * El impuesto a las bebidas que paga, con el código del SII ('24' licores,
   * '25' vinos, '26' cervezas, '27' bebidas, '271' bebidas con mucha azúcar),
   * o null si no paga. La compra a mano lo suma al costo.
   */
  codigoIla?: CodigoIla | null
  /** El código propio del negocio ("CR-470"), aparte del de barras. Un servidor de antes no lo manda. */
  sku?: string | null
  /** La lata, el six-pack y la caja. Un servidor de antes no las manda: se toma como ninguna. */
  presentaciones?: Presentacion[]
  /** Lo que se cobra por el envase retornable (el casco), o null si no tiene. */
  depositoEnvase?: number | null
}

export interface CrearProductoInput extends ConfirmarPrecio {
  nombre: string
  /** La marca, para la rotación. */
  marca?: string
  /** La categoría, texto libre. */
  categoria?: string
  precio: number
  tasaIva: '19' | '0'
  codigo?: string
  unidad?: string
  costo?: number
  stockMinimo?: number
  /** `true` si es bebida alcohólica: el horario de venta de alcohol la frena. */
  esAlcohol?: boolean
  /** El impuesto a las bebidas que paga. Sin valor, no paga. */
  codigoIla?: CodigoIla
  /** El código propio del negocio. */
  sku?: string
}

/**
 * `true` cuando la persona ya dijo "Sí, guardar" a un precio fuera de rango
 * (ver `lib/precio-fuera-de-rango`). Sin esto, el servidor que tiene la regla
 * contesta 409 `PRECIO_FUERA_DE_RANGO`. El que no la tiene lo descarta sin
 * chistar (valida con `whitelist`), así que se puede mandar a los dos.
 */
export interface ConfirmarPrecio {
  confirmarPrecio?: boolean
}

/**
 * Corrección de un producto. Lo que no viene, no se toca; `null` en `codigo` y
 * `costo` los deja sin definir.
 */
export interface ActualizarProductoInput extends ConfirmarPrecio {
  nombre?: string
  /** Lo mínimo que se puede llevar. `null` lo saca. */
  minimoDeVenta?: number | null
  /** Dónde está guardado en el depósito. `null` lo deja sin ubicación. */
  ubicacion?: string | null
  precio?: number
  costo?: number | null
  codigo?: string | null
  unidad?: string
  tasaIva?: '19' | '0'
  stockMinimo?: number
  /** Se arma en el momento: deja de contarse como existencias. */
  sePrepara?: boolean
  /** La marca. `null` la saca. */
  marca?: string | null
  /** La categoría. `null` la saca. */
  categoria?: string | null
  /** Es bebida alcohólica: el horario de venta de alcohol la frena en Vender. */
  esAlcohol?: boolean
  /** El impuesto a las bebidas que paga. `null` se lo saca. */
  codigoIla?: CodigoIla | null
  /** El código propio del negocio. `null` se lo saca. */
  sku?: string | null
}

export interface FilaImportada {
  fila: number
  resultado: 'creado' | 'actualizado' | 'error'
  nombre: string
  /** Por qué falló. Solo en las que fallaron. */
  motivo?: string
  /** Algo que no impidió cargarla pero conviene saber (un código que ya era de otro producto, por ejemplo). */
  aviso?: string
}

export interface ResumenImportacion {
  creados: number
  actualizados: number
  errores: number
  filas: FilaImportada[]
}

export interface ProductoParaRevisar {
  productoId: string
  nombre: string
}

/** Un producto que tiene receta cargada (GET /recetas). */
export interface ProductoConReceta {
  productoId: string
  nombre: string
}

/**
 * Una fila para `POST /productos/importar`, tal cual vino de la planilla.
 *
 * Los números viajan como texto a propósito: el servidor lee "1.290" y "12,5" a
 * la chilena, y falla ESA fila con un motivo si no los entiende. La excepción es
 * el stock inicial, que el contrato pide como número y se lee acá.
 *
 * LO VACÍO NO VIAJA: una celda vacía o una columna que no está es un campo
 * ausente, nunca un texto vacío. `tasaIva: ''` se leía como una tasa inválida.
 * El nombre va siempre, porque el servidor lo exige en cada fila.
 */
export interface FilaDeProductoParaImportar {
  nombre: string
  precio?: string
  costo?: string
  codigo?: string
  unidad?: string
  stockMinimo?: string
  tasaIva?: string
  marca?: string
  categoria?: string
  esAlcohol?: string
  codigosAlternativos?: string
  precioMayorista?: string
  mayoristaDesde?: string
  /** Impuesto a las bebidas: el código del SII o en palabras ("licores", "no paga"). */
  codigoIla?: string
  /** El SKU, el código propio del negocio. */
  sku?: string
  /**
   * Con cuánto parte, en el local activo. Solo se carga en los productos que no
   * tenían ficha de stock: nunca pisa uno que ya existe (PRD O7-RF4).
   */
  stockInicial?: number
}

const RUTA_IMPORTAR_PRODUCTOS = '/productos/importar'

/** Lo que pide la pantalla Productos para una página (`GET /productos/pagina`). */
export interface FiltroDePagina {
  /** Desde 1. */
  pagina: number
  porPagina?: number
  /** Lo escrito en el buscador, tal cual: el servidor le saca las tildes. */
  buscar?: string
  /** La categoría elegida, escrita como venga; vacía = todas. */
  categoria?: string
  estado: 'activos' | 'inactivos'
  /** Por nombre, código, categoría, precio, costo o margen. Un servidor de antes lo deja por nombre. */
  orden?: Orden | null
  /** De precio, costo o margen. */
  rangos?: Rangos
}

/** Una página del catálogo, con lo que hace falta para dibujar las pestañas y los botones de página. */
export interface PaginaDeProductos {
  productos: Producto[]
  /** La que vino: si se pidió una después de la última, es la última. */
  pagina: number
  porPagina: number
  /** Al menos 1, aunque no calce nada. */
  paginas: number
  /** Cuántos calzan con la pestaña, la categoría y la búsqueda juntas. */
  total: number
  /** Los de cada pestaña, sin búsqueda ni categoría. */
  activos: number
  inactivos: number
}

/** Los parámetros de la página, sin los vacíos: así la dirección queda corta y el servidor no recibe `buscar=`. */
export function parametrosDePagina(filtro: FiltroDePagina): string {
  const params = new URLSearchParams({ pagina: String(filtro.pagina), estado: filtro.estado })
  if (filtro.porPagina !== undefined) params.set('porPagina', String(filtro.porPagina))
  const buscar = (filtro.buscar ?? '').trim()
  if (buscar !== '') params.set('buscar', buscar)
  const categoria = (filtro.categoria ?? '').trim()
  if (categoria !== '') params.set('categoria', categoria)
  for (const [clave, valor] of Object.entries(parametrosDeLaTabla(filtro))) params.set(clave, valor)
  return params.toString()
}

export const productosApi = {
  /**
   * EL CATÁLOGO ENTERO. Lo usan el mostrador (que busca lo que lee la pistola
   * en lo que ya tiene) y las pantallas que eligen un producto de la lista. La
   * pantalla Productos ya no: pide de a una página (`pagina`), y la lista
   * entera solo cuando se baja a Excel, se vinculan productos o se junta uno
   * como presentación de otro.
   */
  listar: (todos = false) => http.get<Producto[]>(`/productos${todos ? '?todos=true' : ''}`),
  /** Una página del catálogo, con la búsqueda, la categoría y la pestaña hechas en el servidor. */
  pagina: (filtro: FiltroDePagina) => http.get<PaginaDeProductos>(`/productos/pagina?${parametrosDePagina(filtro)}`),
  /** Las categorías del catálogo, una por estante, para el filtro y para sugerirlas al escribir. */
  categorias: () => http.get<string[]>('/productos/categorias'),
  /** Un producto solo, activo o no: el que se quiere abrir y no está en la página que se mira. */
  ver: (id: string) => http.get<Producto>(`/productos/${encodeURIComponent(id)}`),
  /**
   * De dónde salió el costo: los últimos cambios, con la compra que lo movió
   * (#115 de la lista del 29-11). Quien no ve el costo recibe la lista vacía.
   */
  historialDeCostos: (id: string) => http.get<CambioDeCosto[]>(`/productos/${encodeURIComponent(id)}/costos`),
  /**
   * Carga una lista completa. Una fila mala no voltea el archivo.
   *
   * `conservarCostos` (#100 de la lista del 29-11): la celda de costo no toca a
   * lo que ya tenía costo. Un servidor de antes no lo entiende y cambia los
   * costos como siempre.
   */
  importar: (filas: FilaDeProductoParaImportar[], opciones: { conservarCostos?: boolean } = {}) =>
    http.post<ResumenImportacion>(
      `${RUTA_IMPORTAR_PRODUCTOS}${opciones.conservarCostos === true ? '?costos=conservar' : ''}`,
      { filas },
    ),
  /**
   * La vista previa: la misma respuesta que `importar`, SIN ESCRIBIR NADA (ni
   * productos, ni stock, ni eventos). Es lo que se muestra antes del botón de
   * importar.
   */
  simularImportacion: (filas: FilaDeProductoParaImportar[]) =>
    http.post<ResumenImportacion>(`${RUTA_IMPORTAR_PRODUCTOS}?simular=true`, { filas }),
  crear: (input: CrearProductoInput) => http.post<{ id: string }>('/productos', input),
  /** Declara cómo se compra: "Saco de 25 kg" que trae 25. `null` en el factor lo saca. */
  fraccionamiento: (
    id: string,
    body: { presentacion: string | null; unidadesPorBulto: number | null },
  ) => http.patch(`/productos/${id}/fraccionamiento`, body),
  /**
   * La corrección completa, en una sola llamada. Los `actualizar*` de abajo
   * siguen para el cambio rápido de precio desde el listado; para la ficha se
   * usa este, porque campo por campo dejaba el producto a medio corregir.
   */
  actualizar: (id: string, cambios: ActualizarProductoInput) =>
    http.patch(`/productos/${id}`, cambios),
  actualizarPrecio: (id: string, precio: number, { confirmarPrecio }: ConfirmarPrecio = {}) =>
    http.patch(`/productos/${id}/precio`, confirmarPrecio ? { precio, confirmarPrecio } : { precio }),
  actualizarCosto: (id: string, costo: number | null) =>
    http.patch(`/productos/${id}/costo`, { costo }),
  renombrar: (id: string, nuevoNombre: string) =>
    http.patch(`/productos/${id}/nombre`, { nuevoNombre }),
  /** Suma otro código de barras al mismo producto (el envase nuevo, la promo). */
  agregarCodigo: (id: string, codigo: string) =>
    http.post(`/productos/${id}/codigos`, { codigo }),
  quitarCodigo: (id: string, codigo: string) =>
    http.del(`/productos/${id}/codigos/${encodeURIComponent(codigo)}`),
  /**
   * La segunda forma de venderlo. Los tres juntos, o los tres en null para
   * sacarla: una unidad sin precio no se puede cobrar y un precio sin
   * equivalencia no se puede descontar del stock.
   */
  /** La lista mayorista completa: lo que se manda REEMPLAZA lo que había. */
  definirEscalones: (id: string, escalones: Array<{ desde: number; precio: number }>) =>
    http.patch<void>(`/productos/${id}/escalones`, { escalones }),
  definirUnidadAlternativa: (
    id: string,
    body: { unidad: string | null; precio: number | null; equivalencia: number | null },
  ) => http.patch<void>(`/productos/${id}/unidad-alternativa`, body),
  /** La lista entera de presentaciones de la ficha: lo que no va, se saca. */
  definirPresentaciones: (id: string, presentaciones: PresentacionParaGuardar[]) =>
    http.put<Presentacion[]>(`/productos/${id}/presentaciones`, { presentaciones }),
  /** Una presentación más (la pistola leyó el six-pack de algo que ya se vende suelto). */
  agregarPresentacion: (id: string, presentacion: Omit<PresentacionParaGuardar, 'id'>) =>
    http.post<Presentacion>(`/productos/${id}/presentaciones`, presentacion),
  /**
   * "Este producto es una presentación de otro": `id` (el six-pack cargado
   * aparte) pasa a ser presentación de `productoBaseId`, con su stock
   * convertido y sus códigos, y queda inactivo.
   */
  juntar: (
    id: string,
    body: { productoBaseId: string; nombre?: string; equivalencia: number; precio?: number | null; paraVender: boolean; paraComprar: boolean },
  ) => http.post<Presentacion>(`/productos/${id}/juntar`, body),
  /** El valor del casco (envase retornable). `null` lo saca. */
  definirEnvase: (id: string, deposito: number | null) => http.patch<void>(`/productos/${id}/envase`, { deposito }),
  activar: (id: string) => http.post(`/productos/${id}/activar`),
  desactivar: (id: string) => http.post(`/productos/${id}/desactivar`),
  /**
   * La receta del producto: qué insumos consume y cuánto deja.
   *
   * Cuelga del PRODUCTO, que es donde vive el stock. La escribe el panadero
   * (su insumo baja al producir) y el que arma en el momento lo que vende.
   */
  receta: (id: string) => http.get<Receta | null>(`/productos/${id}/receta`),
  guardarReceta: (
    id: string,
    insumos: Array<{ insumoId: string; cantidad: number; unidad?: string }>,
  ) => http.put<{ costo?: number | null } | void>(`/productos/${id}/receta`, { insumos }),
  borrarReceta: (id: string) => http.del<void>(`/productos/${id}/receta`),

  /**
   * A quiénes hay que preguntarles cómo se reponen.
   *
   * Productos con receta Y ficha de stock propia que nunca registraron una
   * producción. Puede ser una panadería que todavía no anotó su primera
   * horneada, o un producto al que se le olvidó marcar "se arma en el momento" y que
   * por eso no descuenta nada al venderse. El sistema no adivina: pregunta.
   */
  paraRevisar: () => http.get<ProductoParaRevisar[]>('/recetas/para-revisar'),

  /**
   * TODOS los productos que tienen receta, ordenados por nombre.
   *
   * Sin esto la lista de Recetas solo conocía los que se arman en el momento y
   * los que el servidor marca para revisar: un pan con receta y producción ya
   * anotada no aparecía en ninguna de las dos y desaparecía de la lista.
   */
  conReceta: () => http.get<ProductoConReceta[]>('/recetas'),

  /**
   * Los productos que entran como insumo en alguna receta y no tienen receta
   * propia: lo que se compra para producir, no lo que sale del horno. Un
   * servidor de antes no lo tiene (404) y quien no tiene Recetas recibe 403:
   * en los dos casos se toma como ninguno.
   */
  insumos: () => http.get<string[]>('/recetas/insumos').catch(() => [] as string[]),
}

export interface PrecioDelDia {
  productoId: string
  nombre: string
  unidad: string
  /** El estante, para filtrar la planilla. Un backend anterior no la manda. */
  categoria?: string | null
  precio: number
  costo: number | null
  /** El precio de antes del último cambio, o `null` si nunca cambió. */
  precioAnterior: number | null
  cambiadoEl: string | null
}

export interface ResultadoRepreciar {
  actualizados: number
  fallidos: Array<{ productoId: string; motivo: string }>
}

export const preciosApi = {
  delDia: () => http.get<PrecioDelDia[]>('/productos/precios'),
  /**
   * Solo los que cambiaron: lo que no se manda, no se toca. El costo va aparte
   * del precio y es opcional (lo que pagó esa mañana en el mercado).
   */
  repreciar: (precios: Array<{ productoId: string; precio?: number; costo?: number }>) =>
    http.patch<ResultadoRepreciar>('/productos/precios', { precios }),
}
