import { Body, Controller, Get, Param, Patch, Post, Query } from '@nestjs/common';
import { ApiOperation, ApiTags, ApiQuery } from '@nestjs/swagger';
import { ConsultarStockUseCase } from '../../application/consultar-stock.use-case';
import { ListarStocksUseCase } from '../../application/listar-stocks.use-case';
import { ListarStockBajoMinimoUseCase } from '../../application/listar-stock-bajo-minimo.use-case';
import { RegistrarEntradaStockUseCase } from '../../application/registrar-entrada-stock.use-case';
import { RegistrarSalidaStockUseCase } from '../../application/registrar-salida-stock.use-case';
import { AjustarStockUseCase } from '../../application/ajustar-stock.use-case';
import { ListarMovimientosProductoUseCase } from '../../application/listar-movimientos-producto.use-case';
import { AbrirStockProductoUseCase } from '../../application/abrir-stock-producto.use-case';
import { ActualizarStockMinimoUseCase } from '../../application/actualizar-stock-minimo.use-case';
import { AbrirStockDto } from './dto/abrir-stock.dto';
import { RegistrarEntradaDto } from './dto/registrar-entrada.dto';
import { RegistrarSalidaDto } from './dto/registrar-salida.dto';
import { AjustarStockDto } from './dto/ajustar-stock.dto';
import { ActualizarStockMinimoDto } from './dto/actualizar-stock-minimo.dto';
import { MermaQuery } from '../persistence/typeorm/merma.query';
import { PaginaDeStockQuery } from '../persistence/typeorm/pagina-de-stock.query';
import { PaginaDeStockDto } from './dto/pagina-de-stock.dto';
import { ProduccionDelDiaQuery } from '../persistence/typeorm/produccion-del-dia.query';
import { RegistrarProduccionUseCase } from '../../application/registrar-produccion.use-case';
import { RegistrarProduccionDto } from './dto/registrar-produccion.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { diasAcotados } from '@shared/infrastructure/nest/dia-de-la-consulta';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { cantidad, campo, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { diferenciaParaLaBitacora } from './diferencia-en-la-bitacora';
import { VencimientosQuery } from '../persistence/typeorm/vencimientos.query';
import {
  AnotarVencimientoUseCase,
  DarDeBajaVencimientoUseCase,
  DIAS_DE_AVISO_POR_DEFECTO,
  MarcarVencimientoVendidoUseCase,
} from '../../application/vencimientos.use-cases';
import { AnotarVencimientoDto, DarDeBajaVencimientoDto } from './dto/vencimiento.dto';
import { ContarInventarioUseCase, ResultadoDelConteo } from '../../application/contar-inventario.use-case';
import { ContarInventarioDto } from './dto/contar-inventario.dto';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import {
  MotivoNoEsAManoException,
  MotivoSoloAlJuntarException,
  MotivoSoloDelTraspasoException,
} from '../../inventario.exceptions';
import { CausaDeLaSalida, TEXTO_DE_LA_CAUSA, esMotivoAMano } from '../../domain/movimiento-a-mano';

/**
 * Los motivos del traspaso los escribe SOLO el traspaso. Una entrada a mano
 * con "traspaso_entrada" haría aparecer mercadería "llegada de otro local"
 * sin que haya salido de ninguno, y el historial mentiría.
 */
function noFingirUnTraspaso(motivo: string | undefined): void {
  if (motivo === 'traspaso_entrada' || motivo === 'traspaso_salida') throw new MotivoSoloDelTraspasoException();
  // El de juntar dos fichas tampoco: lo escribe solo eso (ver `PasarExistenciasAlJuntarUseCase`).
  if (motivo === 'presentacion') throw new MotivoSoloAlJuntarException();
}

/**
 * La entrada y la salida a mano, solo con los motivos de su lista (revisión
 * del 28-11-2026, ver `movimiento-a-mano.ts`). El traspaso y el juntar fichas
 * conservan su propio error, que dice adónde ir.
 */
function soloMotivoAMano(tipo: 'entrada' | 'salida', motivo: string): void {
  noFingirUnTraspaso(motivo);
  if (!esMotivoAMano(tipo, motivo)) throw new MotivoNoEsAManoException(motivo, tipo);
}

/** " (se rompió)" para la bitácora, o nada si la pantalla no lo dijo. */
function porQue(causa: unknown): string {
  return typeof causa === 'string' && causa in TEXTO_DE_LA_CAUSA ? ` (${TEXTO_DE_LA_CAUSA[causa as CausaDeLaSalida]})` : '';
}

/**
 * Lo que contestan las rutas que mueven stock a mano: SIEMPRE un objeto JSON.
 *
 * Antes la entrada devolvía la palabra `registrado` suelta y Nest la mandaba
 * como texto. La pantalla lee JSON, así que una llegada de mercadería que YA
 * había sumado se veía como un error en inglés; la persona volvía a apretar y
 * sumaba de nuevo, y la ficha de producto nuevo reintentaba sola hasta seis
 * veces (20 quedaba en 120). La salida y el ajuste no contestaban nada: ahora
 * contestan lo mismo, para que las cuatro acciones de la pantalla hablen igual.
 *
 * `ya-estaba` es la respuesta a la misma `claveIdempotencia` repetida: no se
 * volvió a mover nada, y no es un error.
 */
/** Lo que movió un ajuste a mano, en unidades y en plata a costo (re-auditoría del 19-10). */
export interface DiferenciaDelAjuste {
  unidades: number;
  plata: number | null;
  plataMovida: number | null;
  porcentaje: number | null;
  grande: boolean;
  productos: Array<{ productoId: string; descripcion: string; diferencia: number; plata: number | null }>;
}

export interface RespuestaDelMovimiento {
  /** `sin-cambio`: solo el ajuste, cuando lo contado era lo que el sistema tenía. */
  resultado: 'registrado' | 'ya-estaba' | 'sin-cambio';
}

/**
 * Endpoints de inventario del tenant activo (lo resuelve el AuthContextMiddleware).
 * El controller solo traduce HTTP ↔ caso de uso; las reglas viven en el dominio.
 */
/** Hasta cuántos días hacia adelante se mira lo que vence: diez años alcanza para cualquier producto. */
const MAXIMO_DE_DIAS_HACIA_ADELANTE = 3650;

@ApiTags('inventario')
@RequiereModulo('inventario')
@Controller('inventario')
export class InventarioController {
  constructor(
    private readonly consultar: ConsultarStockUseCase,
    private readonly listarTodos: ListarStocksUseCase,
    private readonly listarBajoMinimo: ListarStockBajoMinimoUseCase,
    private readonly abrir: AbrirStockProductoUseCase,
    private readonly registrarEntrada: RegistrarEntradaStockUseCase,
    private readonly registrarSalida: RegistrarSalidaStockUseCase,
    private readonly ajustar: AjustarStockUseCase,
    private readonly listarMovimientos: ListarMovimientosProductoUseCase,
    private readonly actualizarStockMinimo: ActualizarStockMinimoUseCase,
    private readonly merma: MermaQuery,
    private readonly produccion: ProduccionDelDiaQuery,
    private readonly registrarProduccionLote: RegistrarProduccionUseCase,
    private readonly vencimientos: VencimientosQuery,
    private readonly anotarVencimiento: AnotarVencimientoUseCase,
    private readonly darDeBajaVencimiento: DarDeBajaVencimientoUseCase,
    private readonly marcarVendido: MarcarVencimientoVendidoUseCase,
    private readonly contarInventario: ContarInventarioUseCase,
    private readonly paginaDeStockQuery: PaginaDeStockQuery,
  ) {}

  /**
   * LA TOMA DE INVENTARIO: varios productos de una vez, con la hora en que se
   * contaron. Ver `ContarInventarioUseCase`.
   *
   * Va antes de cualquier `:param` por el orden de resolución de Nest. Se
   * anota en la bitácora una vez por envío, con cuántos productos tenían
   * diferencia: es plata que aparece o desaparece del estante.
   */
  @Post('conteo')
  @ApiOperation({ summary: 'Guarda una toma de inventario (lo contado, producto por producto)' })
  @Auditar({
    que: 'stock.conteo',
    accion: 'editar',
    entidad: 'inventario',
    // Un reenvío que no corrigió nada nuevo no se vuelve a anotar.
    si: ({ respuesta }) => Number(campo(respuesta, 'corregidos') ?? 0) > 0,
    detalle: ({ body, respuesta }) => {
      const contados = Array.isArray(body.lineas) ? body.lineas.length : 0;
      const corregidos = Number(campo(respuesta, 'corregidos') ?? 0);
      return (
        `Contó ${contados} ${contados === 1 ? 'producto' : 'productos'}: ${corregidos} con diferencia` +
        diferenciaParaLaBitacora(campo(respuesta, 'diferencia')).texto
      );
    },
    // Re-auditoría del 19-10: la bitácora guarda QUÉ productos y CUÁNTA plata,
    // no solo cuántos.
    datos: ({ body, respuesta }) => ({
      momento: texto(body.momento),
      contados: Array.isArray(body.lineas) ? body.lineas.length : 0,
      corregidos: Number(campo(respuesta, 'corregidos') ?? 0),
      ...diferenciaParaLaBitacora(campo(respuesta, 'diferencia')).datos,
    }),
  })
  async conteo(@Body() dto: ContarInventarioDto): Promise<ResultadoDelConteo> {
    // Contar es de un local: en "Todos los locales" no hay estante que contar.
    SucursalContext.paraEscribir('contar el inventario');
    return this.contarInventario.execute(
      {
        momento: new Date(dto.momento),
        clave: dto.claveIdempotencia,
        sucursalId: SucursalContext.filtro(),
        ...(dto.relojDelAparato !== undefined ? { relojDelAparato: new Date(dto.relojDelAparato) } : {}),
        lineas: dto.lineas.map((l) => ({
          productoId: l.productoId,
          contado: l.contado,
          momento: l.momento === undefined ? undefined : new Date(l.momento),
        })),
      },
      new Date(),
    );
  }

  /**
   * QUÉ SE ESTÁ POR PERDER.
   *
   * Va antes de cualquier `:param` por el orden de resolución de Nest.
   */
  @Get('vencimientos')
  @RequiereModulo('vencimientos')
  @ApiOperation({ summary: 'Lo que vence pronto y lo que ya se venció' })
  @ApiQuery({ name: 'dias', required: false, description: 'Cuántos días mirar hacia adelante' })
  porVencer(@Query('dias') dias?: string) {
    // Con tope: `dias=2147483648` reventaba al sumarlo a la fecha (error interno).
    return this.vencimientos.porVencer(diasAcotados(dias, DIAS_DE_AVISO_POR_DEFECTO, MAXIMO_DE_DIAS_HACIA_ADELANTE));
  }

  @Post('vencimientos/:productoId')
  @RequiereModulo('vencimientos')
  @ApiOperation({ summary: 'Anota hasta cuándo dura lo que acaba de llegar' })
  anotarVence(@Param('productoId') productoId: string, @Body() dto: AnotarVencimientoDto) {
    return this.anotarVencimiento.execute({ productoId, ...dto });
  }

  /** Se pasó: baja el stock como MERMA, que es donde esa plata tiene que verse. */
  @Post('vencimientos/:id/dar-de-baja')
  @RequiereModulo('vencimientos')
  @ApiOperation({ summary: 'Da de baja lo que se venció y lo descuenta como merma' })
  @Auditar({
    que: 'stock.merma',
    accion: 'otro',
    entidad: 'vencimiento',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) =>
      body.cantidad !== undefined ? `Dio de baja ${cantidad(body.cantidad)} por vencido` : 'Dio de baja lo vencido',
    datos: ({ body }) => ({ cantidad: body.cantidad ?? null, motivo: 'vencido' }),
    claveUnica: ({ params }) => `stock.merma:vencimiento:${params.id}`,
  })
  darDeBajaVence(@Param('id') id: string, @Body() dto: DarDeBajaVencimientoDto) {
    return this.darDeBajaVencimiento.execute({ id, cantidad: dto.cantidad });
  }

  /** Se vendió antes de vencer: no mueve stock, solo apaga el aviso. */
  @Post('vencimientos/:id/vendido')
  @RequiereModulo('vencimientos')
  @ApiOperation({ summary: 'Marca el lote como vendido y saca el aviso' })
  vencimientoVendido(@Param('id') id: string) {
    return this.marcarVendido.execute({ id });
  }

  /**
   * Cuánto se perdió en el período y cuánta plata era.
   *
   * Va antes de cualquier `:param` por el orden de resolución de Nest. El
   * período llega como ISO; un rango inválido responde vacío en vez de reventar,
   * igual que en Reportes.
   */
  @Get('merma')
  @ApiOperation({ summary: 'Resumen de merma del período: qué se perdió y cuánto costó' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  resumenDeMerma(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return { costoTotal: 0, productos: 0, detalle: [] };
    }
    return this.merma.resumen(desde, hasta);
  }

  /**
   * El cierre del día: qué se produjo, qué se vendió y qué se perdió.
   *
   * Va antes de cualquier `:param`, igual que `merma`.
   *
   * Las tres rutas de producción piden `produccion`, el módulo de la pantalla
   * del panadero, y no el del stock: anotar la horneada descuenta los insumos
   * por receta, y eso no es lo mismo que mirar una ficha de inventario.
   */
  @Get('produccion')
  @RequiereModulo('produccion')
  @ApiOperation({ summary: 'Producción del período: producido, vendido y perdido por producto' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  produccionDelDia(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return [];
    }
    return this.produccion.delDia(desde, hasta);
  }

  @Post('produccion')
  @RequiereModulo('produccion')
  @ApiOperation({ summary: 'Anota lo que se produjo hoy (entra al stock del local activo)' })
  registrarProduccion(@Body() dto: RegistrarProduccionDto) {
    return this.registrarProduccionLote.execute(
      dto.items,
      dto.tanda ?? null,
      dto.claveIdempotencia ?? null,
    );
  }

  /**
   * LAS HORNEADAS DEL DÍA, una por una.
   *
   * El panadero no hace una producción al día: hace la de las cinco, la de las
   * ocho y la del mediodía. Juntas en un número no dejan ver cuál se le queda.
   */
  @Get('produccion/tandas')
  @RequiereModulo('produccion')
  @ApiOperation({ summary: 'Las horneadas del período, separadas' })
  @ApiQuery({ name: 'desde', description: 'ISO 8601' })
  @ApiQuery({ name: 'hasta', description: 'ISO 8601' })
  tandasDelDia(@Query('desde') desdeIso: string, @Query('hasta') hastaIso: string) {
    const desde = new Date(desdeIso);
    const hasta = new Date(hastaIso);
    if (Number.isNaN(desde.getTime()) || Number.isNaN(hasta.getTime()) || desde > hasta) {
      return [];
    }
    return this.produccion.porTanda(desde, hasta);
  }

  @Get('bajo-minimo')
  @ApiOperation({ summary: 'Lista los productos con stock en o bajo su mínimo' })
  listarStockBajoMinimo() {
    return this.listarBajoMinimo.execute();
  }

  @Get('stock')
  @ApiOperation({ summary: 'Lista todas las fichas de stock del tenant (una sola consulta)' })
  listarStocks() {
    return this.listarTodos.execute();
  }

  /**
   * LA PANTALLA STOCK, DE A UNA PÁGINA (26-11-2026): las fichas con su
   * producto, filtradas, ordenadas y con el resumen de arriba, hechas en la
   * base (ver `PaginaDeStockQuery`). `GET stock` sigue entero: lo usan Contar
   * inventario y la columna Stock de Productos.
   *
   * Va ANTES de `stock/:productoId`, o "pagina" entraría como un id.
   */
  @Get('stock/pagina')
  @ApiOperation({ summary: 'Una página de las fichas de stock, con su producto y el resumen de arriba' })
  paginaDeStock(@Query() dto: PaginaDeStockDto) {
    return this.paginaDeStockQuery.pagina(dto);
  }

  @Get('stock/:productoId')
  @RequiereModulo('inventario', 'ventas')
  @ApiOperation({ summary: 'Consulta el stock de un producto' })
  consultarStock(@Param('productoId') productoId: string) {
    return this.consultar.execute({ productoId });
  }

  @Get('movimientos/:productoId')
  @ApiOperation({ summary: 'El historial de movimientos de un producto, de a tramos, del más reciente hacia atrás' })
  @ApiQuery({ name: 'desde', required: false, description: 'Desde qué lugar (0 es el más reciente)' })
  @ApiQuery({ name: 'cuantos', required: false, description: 'Cuántos: 100 si no se dice, hasta 500' })
  listarMovimientosProducto(
    @Param('productoId') productoId: string,
    @Query('desde') desde?: string,
    @Query('cuantos') cuantos?: string,
  ) {
    return this.listarMovimientos.execute({
      productoId,
      desde: desde === undefined ? undefined : Number(desde),
      cuantos: cuantos === undefined ? undefined : Number(cuantos),
    });
  }

  @Post('stock')
  @ApiOperation({ summary: 'Abre la ficha de stock de un producto' })
  abrirStock(@Body() dto: AbrirStockDto) {
    return this.abrir.execute({ ...dto });
  }

  /**
   * La clave viaja como `referenciaId` con un prefijo POR OPERACIÓN: así el
   * mismo uuid usado por error en una entrada y una salida no hace que la
   * segunda se descarte como "ya estaba" de la primera. El índice único
   * parcial por (negocio, referencia) que ya protege a los handlers hace el
   * resto — la infraestructura estaba, faltaba llevar la clave desde la
   * pantalla.
   */
  @Post('stock/:productoId/entrada')
  @ApiOperation({ summary: 'Registra una entrada de stock (suma cantidad)' })
  async entrada(
    @Param('productoId') productoId: string,
    @Body() dto: RegistrarEntradaDto,
  ): Promise<RespuestaDelMovimiento> {
    soloMotivoAMano('entrada', dto.motivo);
    const { claveIdempotencia, ...datos } = dto;
    const resultado = await this.registrarEntrada.execute({
      productoId,
      ...datos,
      referenciaId: claveIdempotencia ? `entrada-manual:${claveIdempotencia}` : undefined,
    });
    return { resultado };
  }

  @Post('stock/:productoId/salida')
  @ApiOperation({ summary: 'Registra una salida de stock (descuenta cantidad)' })
  // Solo la merma: es plata perdida y alguien tiene que responder por ella.
  // Las demás salidas manuales no se anotan en esta primera versión. Desde el
  // 28-11-2026 va con su porqué (se venció, se rompió, robo...).
  @Auditar({
    que: 'stock.merma',
    accion: 'otro',
    entidad: 'producto',
    si: ({ body }) => body.motivo === 'merma',
    objetoId: ({ params }) => params.productoId,
    detalle: ({ body }) => `Anotó merma de ${cantidad(body.cantidad)}${porQue(body.causa)}`,
    datos: ({ body }) => ({ cantidad: body.cantidad, ...(texto(body.causa) ? { causa: texto(body.causa) } : {}) }),
    claveUnica: ({ params, body }) =>
      body.claveIdempotencia ? `stock.merma:${params.productoId}:${texto(body.claveIdempotencia)}` : null,
  })
  async salida(
    @Param('productoId') productoId: string,
    @Body() dto: RegistrarSalidaDto,
  ): Promise<RespuestaDelMovimiento> {
    soloMotivoAMano('salida', dto.motivo);
    // La causa queda en la bitácora (arriba); el kardex guarda el motivo de siempre.
    const { claveIdempotencia, causa: _causa, ...datos } = dto;
    const resultado = await this.registrarSalida.execute({
      productoId,
      ...datos,
      referenciaId: claveIdempotencia ? `salida-manual:${claveIdempotencia}` : undefined,
      avisarSiEsGrande: { sucursalId: SucursalContext.filtro() },
    });
    return { resultado };
  }

  @Post('stock/:productoId/ajuste')
  @ApiOperation({ summary: 'Ajusta el stock a la cantidad física contada' })
  // `stock.ajustado` también existe como evento, pero no trae quién contó: el
  // ajuste se anota acá y el evento queda en la lista de los que no se auditan.
  @Auditar({
    que: 'stock.ajuste',
    accion: 'editar',
    entidad: 'producto',
    // "ya-estaba" es el mismo conteo reenviado y "sin-cambio" es que calzaba:
    // ninguno movió nada, no se anotan.
    si: ({ respuesta }) => campo(respuesta, 'resultado') === 'registrado',
    objetoId: ({ params }) => params.productoId,
    detalle: ({ body, respuesta }) =>
      `Ajustó el stock a ${cantidad(body.cantidadNueva)}${texto(body.motivo) && body.motivo !== 'ajuste_manual' ? `: ${texto(body.motivo)}` : ''}` +
      diferenciaParaLaBitacora(campo(respuesta, 'diferencia')).texto,
    datos: ({ body, respuesta }) => ({
      cantidadNueva: body.cantidadNueva,
      motivo: texto(body.motivo) || 'ajuste_manual',
      ...diferenciaParaLaBitacora(campo(respuesta, 'diferencia')).datos,
    }),
    claveUnica: ({ params, body }) =>
      body.claveIdempotencia ? `stock.ajuste:${params.productoId}:${texto(body.claveIdempotencia)}` : null,
  })
  async ajusteStock(
    @Param('productoId') productoId: string,
    @Body() dto: AjustarStockDto,
  ): Promise<RespuestaDelMovimiento & { diferencia?: DiferenciaDelAjuste }> {
    noFingirUnTraspaso(dto.motivo);
    const { claveIdempotencia, ...datos } = dto;
    const { resultado, diferencia, medida } = await this.ajustar.ajustarConDiferencia({
      productoId,
      ...datos,
      referenciaId: claveIdempotencia ? `ajuste-manual:${claveIdempotencia}` : undefined,
      sucursalId: SucursalContext.filtro(),
    });
    // Campo nuevo y opcional: la pantalla de antes lee solo `resultado`.
    if (diferencia === null) return { resultado };
    return {
      resultado,
      diferencia: {
        unidades: diferencia,
        plata: medida?.plata ?? null,
        plataMovida: medida?.plataMovida ?? null,
        porcentaje: medida?.porcentaje ?? null,
        grande: medida?.grande ?? false,
        productos: medida?.productos ?? [],
      },
    };
  }

  @Patch('stock/:productoId/minimo')
  @ApiOperation({ summary: 'Fija el stock mínimo de una ficha ya abierta (puede reevaluar la alerta de stock bajo)' })
  actualizarMinimo(@Param('productoId') productoId: string, @Body() dto: ActualizarStockMinimoDto) {
    return this.actualizarStockMinimo.execute({ productoId, ...dto });
  }
}
