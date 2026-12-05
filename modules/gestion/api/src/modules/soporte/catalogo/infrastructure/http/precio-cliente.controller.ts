import { Body, Controller, Delete, Get, Put, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { FijarPrecioClienteUseCase } from '../../application/precio-cliente/fijar-precio-cliente.use-case';
import { QuitarPrecioClienteUseCase } from '../../application/precio-cliente/quitar-precio-cliente.use-case';
import { ResolverPrecioUseCase } from '../../application/precio-cliente/resolver-precio.use-case';
import { ListarPreciosDeClienteUseCase } from '../../application/precio-cliente/listar-precios-cliente.use-case';
import { FijarPrecioClienteDto } from './dto/fijar-precio-cliente.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/**
 * Endpoints de precios especiales por cliente (overrides sobre el precio base
 * de Producto; RN-11/RN-12) del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('catalogo')
@RequiereModulo('clientes', 'ventas')
@Controller('precios-cliente')
export class PrecioClienteController {
  constructor(
    private readonly fijar: FijarPrecioClienteUseCase,
    private readonly quitar: QuitarPrecioClienteUseCase,
    private readonly resolver: ResolverPrecioUseCase,
    private readonly listarDeCliente: ListarPreciosDeClienteUseCase,
  ) {}

  /**
   * Los precios especiales de un cliente, con el de lista al lado.
   *
   * Sin esto, fijar precios era una función que existía y no se podía usar: no
   * había pantalla porque no había forma de listar lo que ya estaba puesto.
   */
  @Get()
  @ApiOperation({ summary: 'Los precios especiales de un cliente, contra el precio de lista' })
  @ApiQuery({ name: 'clienteId', description: 'Id del cliente' })
  listarPrecios(@Query('clienteId') clienteId: string) {
    return this.listarDeCliente.execute(clienteId);
  }

  /**
   * EL PRECIO ESPECIAL LO PONE UN ADMINISTRADOR, Y QUEDA EN LA BITÁCORA
   * (auditoría del 12-11-2026). El tope de descuento compara la venta contra
   * el precio pactado del cliente: con el permiso de Ventas, un cajero le
   * pactaba $1 a un conocido y después le vendía a ese precio sin pedir la
   * clave, y no quedaba quién lo había pactado. Verlos y resolverlos sigue
   * abierto para Ventas, que los necesita para cobrar.
   */
  @Put()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Fija (crea o actualiza) el precio especial de un producto para un cliente. Solo administrador' })
  @Auditar({
    que: 'precio-cliente.fijado',
    accion: 'editar',
    entidad: 'producto',
    objetoId: ({ respuesta }) => campo(respuesta, 'productoId') as string | undefined,
    detalle: ({ respuesta }) =>
      campo(respuesta, 'precioAnterior') == null
        ? `Le puso a un cliente un precio especial de ${pesos(campo(respuesta, 'precio'))}`
        : `Le cambió a un cliente el precio especial de ${pesos(campo(respuesta, 'precioAnterior'))} a ${pesos(campo(respuesta, 'precio'))}`,
    datos: ({ respuesta }) => ({
      clienteId: campo(respuesta, 'clienteId') ?? null,
      antes: campo(respuesta, 'precioAnterior') ?? null,
      despues: campo(respuesta, 'precio') ?? null,
    }),
  })
  fijarPrecio(@Body() dto: FijarPrecioClienteDto) {
    return this.fijar.execute({ ...dto });
  }

  @Delete()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Quita el precio especial: el cliente vuelve a pagar el precio de lista. Solo administrador' })
  @Auditar({
    que: 'precio-cliente.quitado',
    accion: 'editar',
    entidad: 'producto',
    objetoId: ({ respuesta }) => campo(respuesta, 'productoId') as string | undefined,
    detalle: ({ respuesta }) => `Le quitó a un cliente el precio especial de ${pesos(campo(respuesta, 'precioAnterior'))}`,
    datos: ({ respuesta }) => ({
      clienteId: campo(respuesta, 'clienteId') ?? null,
      antes: campo(respuesta, 'precioAnterior') ?? null,
    }),
    // Quitar uno que no estaba no cambió nada: no hay qué anotar.
    si: ({ respuesta }) => campo(respuesta, 'precioAnterior') != null,
  })
  @ApiQuery({ name: 'productoId', description: 'Id del producto' })
  @ApiQuery({ name: 'clienteId', description: 'Id del cliente' })
  quitarPrecio(@Query('productoId') productoId: string, @Query('clienteId') clienteId: string) {
    return this.quitar.execute({ productoId, clienteId });
  }

  @Get('resolver')
  @ApiOperation({
    summary: 'Resuelve el precio efectivo de un producto para un cliente: el especial si existe, si no el de lista',
  })
  @ApiQuery({ name: 'productoId', description: 'Id del producto' })
  @ApiQuery({ name: 'clienteId', description: 'Id del cliente (opcional)', required: false })
  @ApiQuery({
    name: 'cantidad',
    description: 'Cuántas unidades lleva: decide el escalón mayorista (opcional)',
    required: false,
  })
  resolverPrecio(
    @Query('productoId') productoId: string,
    @Query('clienteId') clienteId?: string,
    @Query('cantidad') cantidad?: string,
  ) {
    return this.resolver.execute({
      productoId,
      clienteId: clienteId ?? null,
      cantidad: cantidad === undefined ? null : Number(cantidad),
    });
  }
}
