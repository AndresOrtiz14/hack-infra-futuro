import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, Req } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { CrearProductoUseCase } from '../../application/producto/crear-producto.use-case';
import { ImportarProductosUseCase } from '../../application/producto/importar-productos.use-case';
import { ListarProductosActivosUseCase } from '../../application/producto/listar-productos-activos.use-case';
import { ListarPaginaDeProductosUseCase } from '../../application/producto/listar-pagina-de-productos.use-case';
import { ListarCategoriasUseCase } from '../../application/producto/listar-categorias.use-case';
import { VerProductoUseCase } from '../../application/producto/ver-producto.use-case';
import { PaginaDeProductosDto } from './dto/pagina-de-productos.dto';
import { ActualizarPrecioProductoUseCase } from '../../application/producto/actualizar-precio-producto.use-case';
import { ActualizarCostoProductoUseCase } from '../../application/producto/actualizar-costo-producto.use-case';
import { ActivarProductoUseCase } from '../../application/producto/activar-producto.use-case';
import { DesactivarProductoUseCase } from '../../application/producto/desactivar-producto.use-case';
import { RenombrarProductoUseCase } from '../../application/producto/renombrar-producto.use-case';
import { ActualizarProductoUseCase } from '../../application/producto/actualizar-producto.use-case';
import { RepreciarProductosUseCase } from '../../application/producto/repreciar-productos.use-case';
import { PreciosDelDiaQuery } from '../persistence/typeorm/precios-del-dia.query';
import { CambioDeCosto, HistorialDeCostosQuery } from '../persistence/typeorm/historial-de-costos.query';
import { RepreciarDto } from './dto/repreciar.dto';
import { DefinirFraccionamientoUseCase } from '../../application/producto/definir-fraccionamiento.use-case';
import { DefinirFraccionamientoDto } from './dto/definir-fraccionamiento.dto';
import { DefinirPackUseCase } from '../../application/producto/definir-pack.use-case';
import { DefinirUnidadAlternativaUseCase } from '../../application/producto/definir-unidad-alternativa.use-case';
import { DefinirEscalonesPrecioUseCase } from '../../application/producto/definir-escalones-precio.use-case';
import { DefinirPackDto } from './dto/definir-pack.dto';
import { DefinirUnidadAlternativaDto } from './dto/definir-unidad-alternativa.dto';
import { DefinirEscalonesPrecioDto } from './dto/definir-escalones-precio.dto';
import { DefinirEnvaseUseCase } from '../../application/producto/definir-envase.use-case';
import { DefinirEnvaseDto } from './dto/definir-envase.dto';
import {
  AgregarCodigoProductoUseCase,
  QuitarCodigoProductoUseCase,
} from '../../application/producto/codigos-producto.use-cases';
import { CodigoProductoDto } from './dto/codigo-producto.dto';
import {
  AgregarPresentacionUseCase,
  DefinirPresentacionesUseCase,
} from '../../application/producto/presentaciones.use-cases';
import { JuntarComoPresentacionUseCase } from '../../application/producto/juntar-como-presentacion.use-case';
import {
  AgregarPresentacionDto,
  DefinirPresentacionesDto,
  JuntarComoPresentacionDto,
} from './dto/presentaciones.dto';
import { ImportarProductosDto } from './dto/importar-productos.dto';
import { CrearProductoDto } from './dto/crear-producto.dto';
import { ActualizarPrecioProductoDto } from './dto/actualizar-precio-producto.dto';
import { ActualizarCostoProductoDto } from './dto/actualizar-costo-producto.dto';
import { RenombrarProductoDto } from './dto/renombrar-producto.dto';
import { ActualizarProductoDto } from './dto/actualizar-producto.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { QuienPide, puedeVerElCosto, sinElCostoSiNoCorresponde } from './quien-ve-el-costo';

/**
 * Endpoints del catálogo de productos del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 * Los casos de uso lanzan `ProductoNoEncontradoException` cuando el id no
 * existe; el `ErrorDeNegocioFilter` global la traduce a 404, así que este
 * controller no necesita manejarla explícitamente.
 *
 * STOCK O CONFIGURACIÓN. Los productos son el catálogo con que se vende, no el
 * stock: un negocio que apagó Stock (la cafetería que no cuenta botellas) igual
 * tiene que poder cargar el producto nuevo que la pistola no encontró en Vender.
 * Hasta el 24-10-2026 eso le andaba al administrador porque el guard lo dejaba
 * pasar a todo; desde que el guard mira lo que el negocio tiene encendido,
 * pedir solo `inventario` lo dejaba sin poder crear ni corregir un producto.
 * `config` no se puede apagar y la tiene el administrador, así que el cajero
 * sigue igual que antes: sin Stock otorgado no toca el catálogo.
 */
@ApiTags('catalogo')
@RequiereModulo('inventario', 'config')
@Controller('productos')
export class ProductoController {
  constructor(
    private readonly crear: CrearProductoUseCase,
    private readonly importar: ImportarProductosUseCase,
    private readonly listar: ListarProductosActivosUseCase,
    private readonly actualizarPrecio: ActualizarPrecioProductoUseCase,
    private readonly actualizarCosto: ActualizarCostoProductoUseCase,
    private readonly activar: ActivarProductoUseCase,
    private readonly desactivar: DesactivarProductoUseCase,
    private readonly renombrar: RenombrarProductoUseCase,
    private readonly actualizar: ActualizarProductoUseCase,
    private readonly repreciar: RepreciarProductosUseCase,
    private readonly preciosDelDia: PreciosDelDiaQuery,
    private readonly definirFraccionamiento: DefinirFraccionamientoUseCase,
    private readonly definirPack: DefinirPackUseCase,
    private readonly definirUnidadAlternativa: DefinirUnidadAlternativaUseCase,
    private readonly definirEscalones: DefinirEscalonesPrecioUseCase,
    private readonly definirEnvase: DefinirEnvaseUseCase,
    private readonly agregarCodigo: AgregarCodigoProductoUseCase,
    private readonly quitarCodigo: QuitarCodigoProductoUseCase,
    private readonly definirPresentaciones: DefinirPresentacionesUseCase,
    private readonly agregarPresentacion: AgregarPresentacionUseCase,
    private readonly juntar: JuntarComoPresentacionUseCase,
    private readonly listarPagina: ListarPaginaDeProductosUseCase,
    private readonly listarCategorias: ListarCategoriasUseCase,
    private readonly ver: VerProductoUseCase,
    private readonly historialDeCostos: HistorialDeCostosQuery,
  ) {}

  /**
   * La planilla para re-preciar: precio de hoy, el de antes del último cambio y
   * el costo, todo junto.
   *
   * Las dos rutas van ANTES de cualquier `:id` por el orden de resolución de
   * Nest: si no, `precios` entraría como el id de un producto.
   *
   * Desde el 24-10-2026 son parte de Stock, para todos y en el plan Inicio
   * ("Cambiar precios", dentro de Productos): piden lo mismo que el resto del
   * catálogo, Stock o Configuración. Antes pedían su propio módulo, el Precio
   * del día, atado a la verdulería y la panadería.
   */
  @Get('precios')
  @ApiOperation({ summary: 'Precios de hoy con el anterior y el costo, para repreciar' })
  listarPreciosDelDia() {
    return this.preciosDelDia.listar();
  }

  @Patch('precios')
  @ApiOperation({ summary: 'Cambia el precio de varios productos de una vez' })
  repreciarProductos(@Body() dto: RepreciarDto) {
    return this.repreciar.execute(dto.precios);
  }

  /**
   * LA PANTALLA PRODUCTOS, DE A UNA PÁGINA (26-11-2026): la búsqueda, la
   * categoría y la pestaña las hace la base, con las reglas de
   * `domain/busqueda-de-productos.ts`. Pide lo de la clase, Stock o
   * Configuración: es la pantalla del catálogo, no la lectura que hacen el
   * mostrador o los pedidos, que siguen con `GET /productos` entero.
   *
   * Esta ruta, `categorias` y cualquier otra fija van ANTES de `GET :id`.
   */
  @Get('pagina')
  @ApiOperation({ summary: 'Una página del catálogo, con búsqueda, categoría y pestaña resueltas en el servidor' })
  async paginaDeProductos(@Query() dto: PaginaDeProductosDto, @Req() req?: { user?: QuienPide }) {
    const pagina = await this.listarPagina.execute({ ...dto, veElCosto: puedeVerElCosto(req?.user) });
    return { ...pagina, productos: sinElCostoSiNoCorresponde(pagina.productos, req?.user) };
  }

  @Get('categorias')
  @ApiOperation({ summary: 'Las categorías del catálogo, una por estante, para los botones del filtro' })
  categoriasDelCatalogo() {
    return this.listarCategorias.execute();
  }

  /**
   * QUIÉN LEE EL CATÁLOGO: casi todas las pantallas que cargan algo.
   *
   * Stock y el mostrador, pero también Pedidos al armar lo que se entrega y
   * Producción al anotar la horneada. Están nombradas una por una desde que cada
   * pantalla pide su propia clave: con `inventario` y `ventas` a secas, al que
   * solo arma pedidos el panel de agregar le quedaba vacío, que es peor que no
   * dejarlo entrar.
   */
  @Get()
  @RequiereModulo('inventario', 'ventas', 'pedidos', 'produccion')
  @ApiOperation({ summary: "Lista los productos del tenant (solo activos; con ?todos=true incluye desactivados)" })
  async listarActivos(@Query('todos') todos?: string, @Req() req?: { user?: QuienPide }) {
    // El cajero no se lleva el costo (ver `quien-ve-el-costo.ts`).
    return sinElCostoSiNoCorresponde(await this.listar.execute({ incluirInactivos: todos === 'true' }), req?.user);
  }

  /**
   * La carga masiva de la migración: "cambiate, te damos la plantilla".
   *
   * Va antes de cualquier `:id` por el orden de resolución de Nest. Responde
   * 200 aunque haya filas con error: el archivo se procesó, y lo que falló
   * viene detallado fila por fila. Un 4xx obligaría al front a adivinar si se
   * cargó algo o nada.
   *
   * La llama la pantalla Productos (la carga desde planilla y su vista previa),
   * así que pide la clave de la clase, `inventario`, y no las que se sumaron a
   * `GET /productos` para LEER el catálogo desde los pedidos o la producción.
   */
  @Post('importar')
  @ApiOperation({ summary: 'Carga una lista de productos; devuelve qué pasó con cada fila' })
  @ApiQuery({ name: 'simular', required: false, description: "'true' responde lo mismo sin escribir nada (la vista previa)" })
  @ApiQuery({
    name: 'costos',
    required: false,
    description: "'conservar' no le cambia el costo a los productos que ya tenían uno (la lista bajada antes de una compra)",
  })
  importarProductos(
    @Body() dto: ImportarProductosDto,
    @Query('simular') simular?: string,
    @Query('costos') costos?: string,
  ) {
    // El stock inicial es de UN local: desde la vista consolidada no hay dónde
    // dejarlo, y los productos nacerían con la ficha en 0 en todos lados. Se
    // corta antes de escribir nada, simulando o no, para que la vista previa
    // avise lo mismo que la importación.
    if (dto.filas.some((fila) => (fila.stockInicial ?? '').toString().trim() !== '')) {
      SucursalContext.paraEscribir('cargar el stock inicial');
    }
    return this.importar.execute(dto.filas, { simular: simular === 'true', conservarCostos: costos === 'conservar' });
  }

  @Post()
  @ApiOperation({ summary: 'Crea un producto en el catálogo global del tenant' })
  crearProducto(@Body() dto: CrearProductoDto) {
    return this.crear.execute({ ...dto });
  }

  @Patch(':id/precio')
  @ApiOperation({ summary: 'Actualiza el precio base de un producto (RN-08)' })
  actualizarPrecioProducto(@Param('id') id: string, @Body() dto: ActualizarPrecioProductoDto) {
    return this.actualizarPrecio.execute({ id, precio: dto.precio, confirmarPrecio: dto.confirmarPrecio });
  }

  @Patch(':id/fraccionamiento')
  @ApiOperation({ summary: 'Declara cómo se compra el producto (saco, caja) y cuántas unidades trae' })
  definirFraccionamientoProducto(
    @Param('id') id: string,
    @Body() dto: DefinirFraccionamientoDto,
  ) {
    return this.definirFraccionamiento.execute({
      id,
      presentacion: dto.presentacion ?? null,
      unidadesPorBulto: dto.unidadesPorBulto ?? null,
    });
  }

  /**
   * La misma mercadería con más de un código de barras.
   *
   * El envase viejo y el nuevo, el importado y el nacional. Sin esto, el código
   * que la pistola no encontraba terminaba en una ficha nueva y el stock del
   * producto quedaba partido en dos.
   */
  @Post(':id/codigos')
  @ApiOperation({ summary: 'Suma otro código de barras al mismo producto' })
  agregarCodigoProducto(@Param('id') id: string, @Body() dto: CodigoProductoDto) {
    return this.agregarCodigo.execute({ id, codigo: dto.codigo });
  }

  @Delete(':id/codigos/:codigo')
  @ApiOperation({ summary: 'Saca un código de barras del producto' })
  quitarCodigoProducto(@Param('id') id: string, @Param('codigo') codigo: string) {
    return this.quitarCodigo.execute({ id, codigo });
  }

  /**
   * LA LATA, EL SIX-PACK Y LA CAJA: la lista entera de presentaciones de la
   * ficha. Las que traen id se corrigen, las nuevas se suman y las que no
   * vienen se sacan.
   */
  @Put(':id/presentaciones')
  @ApiOperation({ summary: 'Define la lista de presentaciones del producto (vacía las saca todas)' })
  definirPresentacionesProducto(@Param('id') id: string, @Body() dto: DefinirPresentacionesDto) {
    return this.definirPresentaciones.execute({ id, presentaciones: dto.presentaciones });
  }

  /** Una presentación más: la pistola leyó el six-pack de algo que ya se vende suelto. */
  @Post(':id/presentaciones')
  @ApiOperation({ summary: 'Suma una presentación (con su código de barras) a un producto' })
  agregarPresentacionProducto(@Param('id') id: string, @Body() dto: AgregarPresentacionDto) {
    return this.agregarPresentacion.execute({ ...dto, id });
  }

  /**
   * "Este producto es una presentación de otro": la ficha `:id` (el six-pack
   * cargado aparte) pasa a ser una presentación de `productoBaseId` (la lata),
   * con su stock convertido y sus códigos, y queda inactiva.
   */
  @Post(':id/juntar')
  @ApiOperation({ summary: 'Junta este producto como presentación de otro: pasa stock y códigos, y lo desactiva' })
  juntarComoPresentacion(@Param('id') id: string, @Body() dto: JuntarComoPresentacionDto) {
    return this.juntar.execute({ ...dto, id });
  }

  @Patch(':id/envase')
  @ApiOperation({ summary: 'Define cuánto vale el envase retornable del producto' })
  definirEnvaseProducto(@Param('id') id: string, @Body() dto: DefinirEnvaseDto) {
    return this.definirEnvase.execute({ id, deposito: dto.deposito ?? null });
  }

  @Patch(':id/pack')
  @ApiOperation({ summary: 'Define el pack de venta (cuántas unidades y a qué precio)' })
  definirPackProducto(@Param('id') id: string, @Body() dto: DefinirPackDto) {
    return this.definirPack.execute({
      id,
      unidades: dto.unidades ?? null,
      precio: dto.precio ?? null,
    });
  }

  /** La palta por kilo Y de a una, sin partir el stock en dos fichas. */
  @Patch(':id/unidad-alternativa')
  @ApiOperation({ summary: 'Define la segunda unidad de venta (nombre, precio y equivalencia)' })
  definirUnidadAlternativaProducto(
    @Param('id') id: string,
    @Body() dto: DefinirUnidadAlternativaDto,
  ) {
    return this.definirUnidadAlternativa.execute({
      id,
      unidad: dto.unidad ?? null,
      precio: dto.precio ?? null,
      equivalencia: dto.equivalencia ?? null,
    });
  }

  /** La lista mayorista: 1 a 9 un precio, 10 a 49 otro, 50 o más otro. */
  @Patch(':id/escalones')
  @ApiOperation({ summary: 'Define la lista de precios por cantidad; vacía la borra' })
  definirEscalonesProducto(@Param('id') id: string, @Body() dto: DefinirEscalonesPrecioDto) {
    return this.definirEscalones.execute({ id, escalones: dto.escalones });
  }

  @Patch(':id/costo')
  @ApiOperation({ summary: 'Actualiza el costo de un producto; sin body lo deja sin definir (RN-05)' })
  actualizarCostoProducto(@Param('id') id: string, @Body() dto: ActualizarCostoProductoDto) {
    return this.actualizarCosto.execute({ id, costo: dto.costo ?? null });
  }

  @Post(':id/activar')
  @ApiOperation({ summary: 'Activa un producto desactivado (RN-09)' })
  activarProducto(@Param('id') id: string) {
    return this.activar.execute({ id });
  }

  @Post(':id/desactivar')
  @ApiOperation({ summary: 'Desactiva un producto sin borrar su historial (RN-09/RN-10)' })
  desactivarProducto(@Param('id') id: string) {
    return this.desactivar.execute({ id });
  }

  /**
   * La corrección completa de un producto, en una sola llamada.
   *
   * Los `PATCH` por campo de abajo siguen existiendo (los usan integraciones y
   * el cambio rápido de precio), pero para editar la ficha se usa este: cada
   * campo por separado dejaba el producto a medio corregir si uno fallaba.
   */
  @Patch(':id')
  @ApiOperation({ summary: 'Corrige un producto: nombre, precio, costo, código, unidad, IVA y stock mínimo' })
  actualizarProducto(@Param('id') id: string, @Body() dto: ActualizarProductoDto) {
    return this.actualizar.execute({ id, ...dto });
  }

  /**
   * DE DÓNDE SALIÓ EL COSTO (revisión del 28-11-2026, #115): los últimos
   * cambios, con de cuánto a cuánto y la compra que lo movió si se sabe. Quien
   * no puede ver el costo recibe la lista vacía, como recibe `costo: null`.
   */
  @Get(':id/costos')
  @ApiOperation({ summary: 'Los últimos cambios de costo de un producto, con la compra que lo movió' })
  @ApiQuery({ name: 'limite', required: false, description: 'Cuántos, del más nuevo al más viejo (30 si no se dice, hasta 200)' })
  async historialDeCostosDelProducto(
    @Param('id') id: string,
    @Query('limite') limite?: string,
    @Req() req?: { user?: QuienPide },
  ): Promise<CambioDeCosto[]> {
    if (!puedeVerElCosto(req?.user)) return [];
    return this.historialDeCostos.delProducto(id, limite === undefined ? undefined : Number(limite));
  }

  @Patch(':id/nombre')
  @ApiOperation({ summary: 'Renombra un producto (RN-01: el nombre nunca queda vacío)' })
  renombrarProducto(@Param('id') id: string, @Body() dto: RenombrarProductoDto) {
    return this.renombrar.execute({ id, nuevoNombre: dto.nuevoNombre });
  }

  /**
   * Un producto solo, activo o no: el que se quiere abrir y no está en la
   * página que se está mirando. Va AL FINAL a propósito: declarado antes,
   * `GET :id` se tragaría `pagina`, `categorias` y `precios`.
   */
  @Get(':id')
  @ApiOperation({ summary: 'Un producto, con la misma forma que en la lista' })
  async verProducto(@Param('id') id: string, @Req() req?: { user?: QuienPide }) {
    return sinElCostoSiNoCorresponde([await this.ver.execute(id)], req?.user)[0];
  }
}
