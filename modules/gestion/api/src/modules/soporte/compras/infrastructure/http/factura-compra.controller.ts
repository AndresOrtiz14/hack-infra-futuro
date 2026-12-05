import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { ConfirmacionDeAdminPort } from '../../application/ports/confirmacion-de-admin.port';
import { ClaveParaAnularCompraException } from '../../compras.exceptions';
import { AnularFacturaCompraDto } from './dto/anular-factura-compra.dto';
import {
  ReintentarRecepcionUseCase,
  VerRecepcionUseCase,
} from '../../application/factura-compra/ver-recepcion.use-case';
import { ConsultarEmparejamientosUseCase } from '../../application/factura-compra/consultar-emparejamientos.use-case';
import { RegistrarFacturaCompraUseCase } from '../../application/factura-compra/registrar-factura-compra.use-case';
import { PagarFacturaCompraUseCase } from '../../application/factura-compra/pagar-factura-compra.use-case';
import { AnularFacturaCompraUseCase } from '../../application/factura-compra/anular-factura-compra.use-case';
import { ListarFacturasPendientesUseCase } from '../../application/factura-compra/listar-facturas-pendientes.use-case';
import { ListarFacturasPorProveedorUseCase } from '../../application/factura-compra/listar-facturas-por-proveedor.use-case';
import { RegistrarFacturaCompraDto } from './dto/registrar-factura-compra.dto';
import { CargarFacturaDesdeXmlDto, LeerFacturaDesdeXmlDto } from './dto/factura-desde-xml.dto';
import { LeerFacturaDelProveedorUseCase } from '../../application/factura-compra/leer-factura-del-proveedor.use-case';
import { CargarFacturaDelProveedorUseCase } from '../../application/factura-compra/cargar-factura-del-proveedor.use-case';
import { xmlDelArchivo } from './xml-del-archivo';
import { idDelIntento } from '@shared/infrastructure/id-del-intento';
import { PagarFacturaCompraDto } from './dto/pagar-factura-compra.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import {
  AbonarFacturaCompraUseCase,
  CambiarVencimientoFacturaCompraUseCase,
} from '../../application/factura-compra/abonar-factura-compra.use-case';
import { AbonarFacturaCompraDto, CambiarVencimientoDto } from './dto/abonar-factura-compra.dto';

/** Mismo tope por IP que las otras claves de supervisor (`cuenta.controller.ts`). */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/**
 * Endpoints de facturas de compra del tenant activo (lo resuelve el
 * AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('compras')
@RequiereModulo('gastos')
@Controller('facturas-compra')
export class FacturaCompraController {
  constructor(
    private readonly registrar: RegistrarFacturaCompraUseCase,
    private readonly pagar: PagarFacturaCompraUseCase,
    private readonly anular: AnularFacturaCompraUseCase,
    private readonly listarPendientes: ListarFacturasPendientesUseCase,
    private readonly listarPorProveedor: ListarFacturasPorProveedorUseCase,
    private readonly verRecepcion: VerRecepcionUseCase,
    private readonly reintentarRecepcion: ReintentarRecepcionUseCase,
    private readonly consultarEmparejamientos: ConsultarEmparejamientosUseCase,
    private readonly leerDesdeXml: LeerFacturaDelProveedorUseCase,
    private readonly cargarDesdeXml: CargarFacturaDelProveedorUseCase,
    private readonly abonar: AbonarFacturaCompraUseCase,
    private readonly cambiarVencimiento: CambiarVencimientoFacturaCompraUseCase,
    private readonly identidad: ConfirmacionDeAdminPort,
  ) {}

  /**
   * PAGA UNA PARTE de la factura. Lo que sale de la caja lo descuenta
   * tesorería (`compra.abonada`), y queda en la bitácora por el mismo evento.
   */
  @Post(':id/abonos')
  @ApiOperation({ summary: 'Paga una parte de una factura pendiente (abono)' })
  abonarFactura(@Param('id') id: string, @Body() dto: AbonarFacturaCompraDto) {
    return this.abonar.execute(
      {
        facturaId: id,
        cuentaId: dto.cuentaId,
        medioPago: dto.medioPago,
        monto: dto.monto,
        abonoId: dto.claveIdempotencia,
      },
      new Date(),
    );
  }

  @Patch(':id/vencimiento')
  @ApiOperation({ summary: 'Pone o corrige a mano la fecha de vencimiento de una factura' })
  vencimiento(@Param('id') id: string, @Body() dto: CambiarVencimientoDto) {
    return this.cambiarVencimiento.execute({ facturaId: id, fechaVencimiento: dto.fechaVencimiento });
  }

  /**
   * Lee el XML de la factura del proveedor y la deja lista para confirmar:
   * renglones cuadrados, el producto que parece ser cada uno y lo que conviene
   * mirar. No guarda nada.
   */
  @Post('xml/leer')
  @HttpCode(200)
  @ApiOperation({ summary: 'Lee el XML de una factura de proveedor y propone el producto de cada renglón' })
  leerXml(@Body() dto: LeerFacturaDesdeXmlDto) {
    return this.leerDesdeXml.execute({ xml: xmlDelArchivo(dto.archivo) });
  }

  /**
   * Confirma una factura del XML. Los montos salen del archivo, no de la
   * pantalla: lo único que manda la pantalla es qué producto es cada renglón.
   */
  @Post('xml/cargar')
  @ApiOperation({ summary: 'Carga una factura de proveedor desde su XML, con un clic' })
  cargarXml(@Body() dto: CargarFacturaDesdeXmlDto) {
    return this.cargarDesdeXml.execute({
      xml: xmlDelArchivo(dto.archivo),
      tipoDte: dto.tipoDte,
      folio: dto.folio,
      rutEmisor: dto.rutEmisor,
      renglones: dto.renglones,
      fechaVencimiento: dto.fechaVencimiento,
      devuelveMercaderia: dto.devuelveMercaderia,
    });
  }

  /**
   * Cómo llama este proveedor a cada producto tuyo.
   *
   * Lo usa la pantalla de carga para proponer el producto de cada renglón sin
   * que haya que buscarlo de nuevo en el catálogo.
   */
  @Get('emparejamientos/:proveedorId')
  @ApiOperation({ summary: 'Lo que el sistema ya aprendió sobre cómo factura ese proveedor' })
  emparejamientos(@Param('proveedorId') proveedorId: string) {
    return this.consultarEmparejamientos.execute(proveedorId);
  }

  @Get(':id/recepcion')
  @ApiOperation({
    summary: 'Qué de esta factura entró de verdad al inventario, línea por línea',
  })
  recepcion(@Param('id') id: string) {
    return this.verRecepcion.execute(id);
  }

  @Post(':id/recepcion/:indice/reintentar')
  @ApiOperation({
    summary: 'Vuelve a intentar meter al inventario un renglón que no había entrado',
  })
  reintentar(@Param('id') id: string, @Param('indice') indice: string) {
    return this.reintentarRecepcion.execute(id, Number(indice));
  }

  @Get()
  @ApiOperation({
    summary: 'Lista facturas: por proveedor si viene proveedorId, si no las pendientes (cuentas por pagar)',
  })
  @ApiQuery({ name: 'proveedorId', required: false, description: 'Id del proveedor (opcional)' })
  listar(@Query('proveedorId') proveedorId?: string) {
    if (proveedorId) {
      return this.listarPorProveedor.execute({ proveedorId });
    }
    return this.listarPendientes.execute();
  }

  @Post()
  @ApiOperation({
    summary: 'Registra una compra con sus renglones: factura, boleta o sin documento',
  })
  registrarFactura(@Body() dto: RegistrarFacturaCompraDto) {
    const { claveIdempotencia, ...datos } = dto;
    // Con la clave del intento, el reintento por señal cortada es la misma compra.
    return this.registrar.execute({ ...datos, id: idDelIntento('compra', claveIdempotencia) });
  }

  @Patch(':id/pagar')
  @ApiOperation({ summary: 'Paga una factura pendiente desde una cuenta de tesorería' })
  pagarFactura(@Param('id') id: string, @Body() dto: PagarFacturaCompraDto) {
    return this.pagar.execute({ facturaId: id, ...dto });
  }

  /**
   * ANULAR UNA COMPRA PIDE LA CLAVE DE UN ADMINISTRADOR (revisión del
   * 28-11-2026), igual que anular un cobro. Anular saca del stock lo que la
   * compra metió, revierte el costo y borra la deuda con el proveedor, de una
   * compra de cualquier fecha: con solo el permiso de Gastos, cualquiera hacía
   * desaparecer mercadería y deuda. La clave va tipeada de nuevo (la sesión no
   * decide), con el mismo tope por IP que las otras, y la anulación queda en
   * la bitácora por su evento (`compra.anulada`).
   */
  @Patch(':id/anular')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Anula una factura pendiente. Pide la clave de un admin' })
  async anularFactura(@Param('id') id: string, @Body() dto: AnularFacturaCompraDto) {
    if (!dto?.clave || !(await this.identidad.confirmar(dto.clave))) {
      throw new ClaveParaAnularCompraException();
    }
    return this.anular.execute({ facturaId: id });
  }
}
