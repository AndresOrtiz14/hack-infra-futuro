import { Body, Controller, Get, NotFoundException, Patch, Post, Put, Req, UseGuards } from '@nestjs/common';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { ConsultarConfiguracionUseCase } from '../../application/configuracion/consultar-configuracion.use-case';
import { ActualizarColoresUseCase } from '../../application/configuracion/actualizar-colores.use-case';
import { ActualizarTerminologiaUseCase } from '../../application/configuracion/actualizar-terminologia.use-case';
import { ActualizarModulosUseCase } from '../../application/configuracion/actualizar-modulos.use-case';
import { ActualizarDatosNegocioUseCase } from '../../application/configuracion/actualizar-datos-negocio.use-case';
import { VerificarRutEnElSiiUseCase } from '../../application/configuracion/verificar-rut-en-el-sii.use-case';
import { ActualizarColoresDto } from './dto/actualizar-colores.dto';
import { ActualizarTerminologiaDto } from './dto/actualizar-terminologia.dto';
import { ActualizarModulosDto } from './dto/actualizar-modulos.dto';
import { DefinirModulosDto } from './dto/definir-modulos.dto';
import {
  DefinirCircuitoDespachoUseCase,
  DefinirFormatoBalanzaUseCase,
  DefinirTopeDescuentoManualUseCase,
  DefinirSiElCostoLoActualizaLaCompraUseCase,
  DefinirCajaConBancoUseCase,
  DefinirFinDelDiaUseCase,
} from '../../application/configuracion/definir-circuito-despacho.use-case';
import {
  DefinirCajaConBancoDto,
  DefinirCircuitoDespachoDto,
  DefinirCostoAutomaticoDto,
  DefinirFormatoBalanzaDto,
  DefinirTopeDescuentoManualDto,
  DefinirFinDelDiaDto,
} from './dto/definir-circuito-despacho.dto';
import { ConsultarModulosUseCase } from '../../application/configuracion/consultar-modulos.use-case';
import { DefinirModulosUseCase } from '../../application/configuracion/definir-modulos.use-case';
import { ActualizarDatosNegocioDto } from './dto/actualizar-datos-negocio.dto';
import {
  ModuloLibre,
  RequiereModulo,
} from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import {
  AUDITAR_DATOS_DEL_NEGOCIO,
  AUDITAR_MODULOS_CAMBIADOS,
  AUDITAR_MODULOS_DEFINIDOS,
} from './auditoria-de-configuracion';

/**
 * Configuración del tenant ACTIVO (lo resuelve el AuthContextMiddleware). Alimenta el
 * tema de la UI: `GET /configuracion` devuelve terminología + colores + flags de
 * módulos, y los PATCH la pulen (Capa 4). El controller solo traduce HTTP ↔ caso
 * de uso.
 */
@ApiTags('tenancy')
@RequiereModulo('config')
@Controller('configuracion')
export class ConfiguracionController {
  constructor(
    private readonly consultar: ConsultarConfiguracionUseCase,
    private readonly actualizarColores: ActualizarColoresUseCase,
    private readonly actualizarTerminologia: ActualizarTerminologiaUseCase,
    private readonly actualizarModulos: ActualizarModulosUseCase,
    private readonly actualizarNegocio: ActualizarDatosNegocioUseCase,
    private readonly consultarModulos: ConsultarModulosUseCase,
    private readonly definirModulos: DefinirModulosUseCase,
    private readonly definirCircuito: DefinirCircuitoDespachoUseCase,
    private readonly definirBalanza: DefinirFormatoBalanzaUseCase,
    private readonly definirCostoAuto: DefinirSiElCostoLoActualizaLaCompraUseCase,
    private readonly verificarRut: VerificarRutEnElSiiUseCase,
    private readonly definirTopeDescuento: DefinirTopeDescuentoManualUseCase,
    private readonly definirCajaConBanco: DefinirCajaConBancoUseCase,
    private readonly definirFinDelDia: DefinirFinDelDiaUseCase,
  ) {}

  /**
   * CUÁNDO SALE LA MERCADERÍA Y CUÁNDO SE EMITE EL DOCUMENTO.
   *
   * `al_entregar`: la boleta sale al marcar la entrega y el stock baja ahí.
   * `con_guia`: sale una guía al cargar el camión, y se factura después.
   */
  @Patch('despacho')
  // Cambia de qué documento sale la mercadería: del administrador (13-11-2026).
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Define si se factura al entregar o se sale con guía de despacho' })
  definirCircuitoDeDespacho(@Body() dto: DefinirCircuitoDespachoDto) {
    return this.definirCircuito.execute({
      tenantId: TenantContext.currentTenantId(),
      circuito: dto.circuito,
    });
  }

  /**
   * QUÉ TRAE ADENTRO LA ETIQUETA DE LA BALANZA.
   *
   * Evita el error más caro del mostrador que pesa: el cajero mirando la
   * pantalla de la balanza y tipeando la coma en el lugar equivocado.
   */
  /**
   * SI CADA COMPRA RECALCULA SOLA EL COSTO DEL PRODUCTO.
   *
   * Encendido —que es como nace— la factura del proveedor recalcula el costo
   * por promedio ponderado, y el margen de los reportes deja de comparar una
   * venta de hoy contra un costo de hace meses. Se apaga para el negocio que
   * administra el costo a mano.
   */
  @Patch('costo-automatico')
  // Cambia cómo se calcula el costo de todo el catálogo: del administrador (13-11-2026).
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Define si cada compra recalcula sola el costo del producto' })
  definirCostoAutomatico(@Body() dto: DefinirCostoAutomaticoDto) {
    return this.definirCostoAuto.execute({
      tenantId: TenantContext.currentTenantId(),
      activo: dto.activo,
    });
  }

  /**
   * LA CAJA SIMPLE O CON BANCO Y TARJETAS (24-10-2026). Era el módulo "Caja
   * completa". Es de un administrador, como encender un módulo, y queda en la
   * bitácora: cambia lo que ve en la caja todo el que cobra.
   */
  @Patch('caja')
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'config.caja',
    accion: 'editar',
    entidad: 'configuracion',
    detalle: ({ body }) =>
      body.conBanco === true ? 'Dejó la caja con banco y tarjetas' : 'Dejó la caja simple',
    datos: ({ body }) => ({ conBanco: body.conBanco === true }),
  })
  @ApiOperation({ summary: 'Define si la caja es la simple o la que lleva banco y tarjetas' })
  definirModoDeLaCaja(@Body() dto: DefinirCajaConBancoDto) {
    return this.definirCajaConBanco.execute({
      tenantId: TenantContext.currentTenantId(),
      conBanco: dto.conBanco,
    });
  }

  @Patch('balanza')
  @ApiOperation({ summary: 'Define si la etiqueta de la balanza trae el peso o el precio, y cómo empieza' })
  definirFormatoDeBalanza(@Body() dto: DefinirFormatoBalanzaDto) {
    return this.definirBalanza.execute({
      tenantId: TenantContext.currentTenantId(),
      formato: dto.formato ?? null,
      prefijo: dto.prefijo,
    });
  }

  /**
   * EL DESCUENTO A MANO QUE EL CAJERO DA SOLO: sobre este porcentaje, el
   * mostrador pide la clave de un administrador. Queda en la bitácora: es lo
   * que decide cuánto se puede regalar sin que el dueño se entere.
   */
  @Patch('tope-descuento')
  // El tope decide cuándo se pide la clave de un administrador: no lo puede
  // mover quien no lo es, o se autoriza solo (13-11-2026).
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'config.tope-descuento',
    accion: 'editar',
    entidad: 'configuracion',
    detalle: ({ body }) =>
      typeof body.porcentaje === 'number'
        ? `Dejó el descuento a mano sin clave hasta ${body.porcentaje}%`
        : 'Sacó el tope del descuento a mano',
    datos: ({ body }) => ({ porcentaje: typeof body.porcentaje === 'number' ? body.porcentaje : null }),
  })
  @ApiOperation({ summary: 'Define hasta qué % de descuento a mano no se pide la clave de un administrador' })
  definirTopeDeDescuento(@Body() dto: DefinirTopeDescuentoManualDto) {
    return this.definirTopeDescuento.execute({
      tenantId: TenantContext.currentTenantId(),
      porcentaje: dto.porcentaje ?? null,
    });
  }

  /**
   * A QUÉ HORA TERMINA EL DÍA DEL NEGOCIO: con las 05:00, lo vendido de
   * madrugada cuenta en el día de ayer en el Resumen, Reportes, el Excel y Mis
   * ventas. Queda en la bitácora: cambia qué dice cada número "de hoy".
   */
  @Patch('fin-del-dia')
  // Cambia qué cuenta como "hoy" en la caja y los informes: del administrador (13-11-2026).
  @UseGuards(AdminGuard)
  @Auditar({
    que: 'config.fin-del-dia',
    accion: 'editar',
    entidad: 'configuracion',
    detalle: ({ body }) =>
      body.hora === '00:00' ? 'Dejó que el día termine a medianoche' : `Dejó que el día termine a las ${String(body.hora)}`,
    datos: ({ body }) => ({ hora: typeof body.hora === 'string' ? body.hora : null }),
  })
  @ApiOperation({ summary: 'Define a qué hora termina el día del negocio (00:00 a 12:00)' })
  definirFinDelDiaDelNegocio(@Body() dto: DefinirFinDelDiaDto) {
    return this.definirFinDelDia.execute({ tenantId: TenantContext.currentTenantId(), hora: dto.hora });
  }

  /**
   * El catálogo de módulos agrupado por categoría, con lo que este negocio tiene
   * encendido y lo que su plan le permite encender.
   *
   * Va antes que cualquier `:param` de este controller por el orden de
   * resolución de Nest (hoy no hay ninguno, pero el día que lo haya la ruta se
   * rompería en silencio).
   */
  @Get('modulos')
  @ApiOperation({ summary: 'Los módulos del catálogo, por categoría, con lo que el negocio tiene encendido' })
  listarModulos() {
    return this.consultarModulos.execute(TenantContext.currentTenantId());
  }

  /**
   * Encender y apagar módulos es de un administrador, igual que el PATCH de
   * abajo: apagar Fiscal deja de emitir ante el SII, y encenderlo emite con el
   * certificado del dueño. Con el módulo Configuración bastaba.
   */
  @Put('modulos')
  @UseGuards(AdminGuard)
  @Auditar(AUDITAR_MODULOS_DEFINIDOS)
  @ApiOperation({ summary: 'Define exactamente qué módulos quedan encendidos' })
  definirModulosDelNegocio(@Body() dto: DefinirModulosDto) {
    return this.definirModulos.execute({
      tenantId: TenantContext.currentTenantId(),
      claves: dto.claves,
    });
  }

  /**
   * NO SE GATEA POR MÓDULO: es el vocabulario y los colores del negocio, o sea
   * la cáscara que se dibuja antes de cualquier pantalla. Lo lee toda sesión
   * autenticada del tenant y no dice nada que el empleado no tenga delante (el
   * nombre, el RUT y el giro van impresos en cada ticket que entrega).
   *
   * Listaba tres módulos a mano, y así cada pantalla con clave propia quedaba
   * sin el vocabulario del negocio: el del salón no sabía si el local usa carta
   * y el de la cocina veía la app hablando en genérico.
   */
  @Get()
  @ModuloLibre()
  @ApiOperation({ summary: 'Configuración del tenant activo: terminología, colores y módulos (alimenta el tema de la UI)' })
  async consultarConfiguracion() {
    const configuracion = await this.consultar.execute({ tenantId: TenantContext.currentTenantId() });
    if (configuracion == null) {
      throw new NotFoundException('Tu negocio todavía no tiene su configuración');
    }
    return configuracion;
  }

  @Patch('colores')
  @ApiOperation({ summary: 'Actualiza los colores del tema del tenant activo' })
  actualizarColoresConfiguracion(@Body() dto: ActualizarColoresDto) {
    return this.actualizarColores.execute({
      tenantId: TenantContext.currentTenantId(),
      primario: dto.primario,
      secundario: dto.secundario,
    });
  }

  @Patch('terminologia')
  @ApiOperation({ summary: 'Actualiza (parcial) la terminología que ve el usuario' })
  actualizarTerminologiaConfiguracion(@Body() dto: ActualizarTerminologiaDto) {
    return this.actualizarTerminologia.execute({
      tenantId: TenantContext.currentTenantId(),
      cambios: { ...dto },
    });
  }

  /**
   * Los datos del local que se imprimen en el ticket, y el logo.
   *
   * Aparte del emisor fiscal a propósito: esto lo necesita cualquier comercio,
   * emita o no al SII, y hasta ahora el ticket salía con el nombre de la
   * empresa y nada más.
   */
  @Patch('negocio')
  // EL RUT, LA RAZÓN SOCIAL Y EL CORREO SON DEL ADMINISTRADOR (19-10-2026): antes
  // bastaba el permiso de Configuración, y con él se cambiaba el RUT con que se
  // emite. El correo, además, solo el dueño (lo revisa el caso de uso).
  @UseGuards(AdminGuard)
  @Auditar(AUDITAR_DATOS_DEL_NEGOCIO)
  @ApiOperation({ summary: 'Datos del negocio: ticket, logo, RUT, razón social y correo (solo administrador)' })
  actualizarDatosNegocio(@Body() dto: ActualizarDatosNegocioDto, @Req() req: { user?: { usuarioId: string } }) {
    return this.actualizarNegocio.execute({
      tenantId: TenantContext.currentTenantId(),
      ...dto,
      actorId: req.user?.usuarioId ?? null,
    });
  }

  /**
   * LE PREGUNTA AL SII SI EL RUT DEL NEGOCIO EXISTE.
   *
   * El dígito verificador solo dice que el número está bien escrito. Esto va al
   * padrón público de contribuyentes autorizados a emitir documentos
   * electrónicos, que el SII publica abierto, y devuelve lo que el SII sabe.
   *
   * Es POST y no GET porque deja constancia: cuando el RUT figura, queda el
   * sello con la fecha y la razón social que devolvió el SII.
   *
   * SOLO EL ADMINISTRADOR (29-11-2026), como cambiar el RUT: el sello y la
   * razón social que devuelve el SII quedan en la ficha del negocio, y con el
   * permiso de Configuración bastaba para dejarlos puestos.
   */
  @Post('negocio/verificar-rut')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Comprueba el RUT del negocio contra el padrón público del SII' })
  verificarRutDelNegocio() {
    return this.verificarRut.execute({ tenantId: TenantContext.currentTenantId() });
  }

  @Patch('modulos')
  @UseGuards(AdminGuard)
  @Auditar(AUDITAR_MODULOS_CAMBIADOS)
  @ApiOperation({ summary: 'Activa/desactiva (parcial) los módulos del tenant activo' })
  actualizarModulosConfiguracion(@Body() dto: ActualizarModulosDto) {
    return this.actualizarModulos.execute({
      tenantId: TenantContext.currentTenantId(),
      cambios: { ...dto },
    });
  }
}
