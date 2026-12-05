import { Body, Controller, Delete, Get, Logger, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { PlataformaGuard } from '../nest/guards/plataforma.guard';
import { BitacoraDeLaPlataforma } from '@modules/identidad/infrastructure/nest/auditoria/bitacora-de-la-plataforma';
import { ListarNegociosDeLaPlataformaUseCase } from '../../application/plataforma/listar-negocios-de-la-plataforma.use-case';
import { ComprobacionDeLaPasarelaPort } from '../../application/ports/comprobacion-de-la-pasarela.port';
import { RegistrarPagoDelPlanUseCase } from '../../application/plan/registrar-pago-del-plan.use-case';
import { ExtenderPruebaUseCase } from '../../application/plataforma/extender-prueba.use-case';
import { CambiarPlanDelNegocioUseCase } from '../../application/plataforma/cambiar-plan-del-negocio.use-case';
import { DefinirAdicionalesDelNegocioUseCase } from '../../application/plataforma/definir-adicionales-del-negocio.use-case';
import { SuspenderTenantUseCase } from '../../application/tenant/suspender-tenant.use-case';
import { ReactivarTenantUseCase } from '../../application/tenant/reactivar-tenant.use-case';
import { ProveedorDePago } from '../../domain/entities/pago-del-plan.entity';
import { CambiarPlanDelNegocioDto, DefinirAdicionalesDto, ExtenderPruebaDto, RegistrarPagoAManoDto } from './dto/plataforma.dto';

type ConSesion = { user: { usuarioId: string } };

/**
 * LA CONSOLA DE LA PLATAFORMA (O4): ver todos los negocios y activarlos,
 * extenderles la prueba o suspenderlos sin entrar a la base.
 *
 * Todo acá CRUZA NEGOCIOS A PROPÓSITO: el negocio va en la ruta y no sale de
 * la sesión, porque quien llama es de la plataforma y actúa sobre otros. Por
 * eso la clase entera va detrás de `PlataformaGuard`, y ninguna ruta de este
 * controller puede quedar alcanzable sin él.
 *
 * - `@ModuloLibre()`: la consola no es un módulo que se le otorgue a nadie; la
 *   protege el guard de la plataforma.
 * - `@PermitidoSinPlan()`: el usuario de la plataforma vive en algún negocio, y
 *   que ese negocio esté vencido no puede dejar la consola sin poder activar a
 *   otros.
 *
 * Cada acción queda en el log con quién la hizo y sobre qué negocio (O4-RN2);
 * los pagos, además, en la tabla de pagos con `registrado_por`.
 */
@ApiTags('plataforma')
@ModuloLibre()
@PermitidoSinPlan()
@UseGuards(PlataformaGuard)
@Controller('plataforma')
export class PlataformaController {
  private readonly logger = new Logger(PlataformaController.name);

  constructor(
    private readonly listarNegocios: ListarNegociosDeLaPlataformaUseCase,
    private readonly registrarPago: RegistrarPagoDelPlanUseCase,
    private readonly extenderPrueba: ExtenderPruebaUseCase,
    private readonly cambiarPlan: CambiarPlanDelNegocioUseCase,
    private readonly definirAdicionales: DefinirAdicionalesDelNegocioUseCase,
    private readonly suspender: SuspenderTenantUseCase,
    private readonly reactivar: ReactivarTenantUseCase,
    private readonly pasarela: ComprobacionDeLaPasarelaPort,
    private readonly bitacora: BitacoraDeLaPlataforma,
  ) {}

  /** 200 a quien es plataforma y 403 al resto: el front lo usa para mostrar la entrada del menú (O4-RF2). */
  @Get('yo')
  @ApiOperation({ summary: 'Si el usuario de la sesión es de la plataforma' })
  yo(@Req() req: ConSesion) {
    return { usuarioId: req.user.usuarioId, plataforma: true };
  }

  @Get('negocios')
  @ApiOperation({ summary: 'Todos los negocios, cruzando negocios, del más nuevo al más viejo (O4-RF3)' })
  negocios() {
    return this.listarNegocios.execute();
  }

  /**
   * PROBAR LA PASARELA, DE SOLO LECTURA: no crea clientes, no crea planes y no
   * cobra. Sirve para saber si las llaves de Flow quedaron bien el día que se
   * pongan, sin esperar a que un cliente intente pagar.
   *
   * NUNCA DEVUELVE LAS LLAVES NI PARTE DE ELLAS, y tampoco se escriben en el
   * log: lo que queda anotado es quién probó y cómo salió.
   */
  @Get('pasarela')
  @ApiOperation({ summary: 'Si las llaves de la pasarela firman bien, sin cobrarle a nadie' })
  async probarPasarela(@Req() req: ConSesion) {
    const salida = await this.pasarela.comprobar();
    this.logger.log(
      `Plataforma ${req.user.usuarioId} probó la pasarela ${salida.pasarela}: llavesFirman=${String(salida.llavesFirman)}, ambiente=${String(salida.ambiente)}`,
    );
    return salida;
  }

  @Post('negocios/:id/pagos')
  @ApiOperation({ summary: 'Anota un pago a mano y corre el pagado hasta los meses pedidos (O4-RF4)' })
  async pagar(@Param('id') id: string, @Body() dto: RegistrarPagoAManoDto, @Req() req: ConSesion) {
    const salida = await this.registrarPago.execute({
      tenantId: id,
      // A mano, el proveedor es el medio con que pagó.
      proveedor: dto.medio as ProveedorDePago,
      referenciaExterna: dto.referencia ?? randomUUID(),
      plan: dto.plan,
      monto: dto.monto,
      periodo: { meses: dto.meses },
      registradoPor: req.user.usuarioId,
      nota: dto.nota ?? null,
    });
    this.logger.log(
      `Plataforma ${req.user.usuarioId} registró un pago (${salida.resultado}) de $${dto.monto} por ${dto.meses} mes(es) al negocio ${id}`,
    );
    return salida;
  }

  @Patch('negocios/:id/prueba')
  @ApiOperation({ summary: 'Extiende la prueba desde el mayor entre hoy y el fin de la prueba (O4-RF5)' })
  async prueba(@Param('id') id: string, @Body() dto: ExtenderPruebaDto, @Req() req: ConSesion) {
    const salida = await this.extenderPrueba.execute({ tenantId: id, dias: dto.dias });
    this.logger.log(`Plataforma ${req.user.usuarioId} extendió ${dto.dias} día(s) la prueba del negocio ${id}`);
    return salida;
  }

  @Post('negocios/:id/suspension')
  @ApiOperation({ summary: 'Suspende el negocio: mira pero no escribe (O4-RF6)' })
  async suspension(@Param('id') id: string, @Req() req: ConSesion) {
    const salida = await this.suspender.execute({ tenantId: id });
    this.logger.log(`Plataforma ${req.user.usuarioId} suspendió el negocio ${id}`);
    return salida;
  }

  @Delete('negocios/:id/suspension')
  @ApiOperation({ summary: 'Quita la suspensión: vuelve al estado que tenía (O4-RF6)' })
  async quitarSuspension(@Param('id') id: string, @Req() req: ConSesion) {
    const salida = await this.reactivar.execute({ tenantId: id });
    this.logger.log(`Plataforma ${req.user.usuarioId} reactivó el negocio ${id} (quedó ${salida.estado})`);
    return salida;
  }

  @Patch('negocios/:id/plan')
  @ApiOperation({ summary: 'Cambia el plan del negocio sin tocar su estado ni sus fechas (O4-RF7)' })
  async plan(@Param('id') id: string, @Body() dto: CambiarPlanDelNegocioDto, @Req() req: ConSesion) {
    const salida = await this.cambiarPlan.execute({ tenantId: id, plan: dto.plan });
    this.logger.log(`Plataforma ${req.user.usuarioId} dejó el negocio ${id} en el plan ${salida.plan}`);
    return salida;
  }

  /**
   * Para el que no tiene suscripción con tarjeta y no los puede comprar desde
   * Mi plan, como el que paga por transferencia (#157 de la lista del 29-11).
   * Queda en la bitácora del negocio, no solo en el log.
   */
  @Patch('negocios/:id/adicionales')
  @ApiOperation({ summary: 'Deja al negocio con estos adicionales, sin cobrar' })
  async adicionales(@Param('id') id: string, @Body() dto: DefinirAdicionalesDto, @Req() req: ConSesion) {
    const salida = await this.definirAdicionales.execute({ tenantId: id, adicionales: { ...dto } });
    await this.bitacora.anotar({
      negocioId: id,
      quienId: req.user.usuarioId,
      que: 'plataforma.adicionales',
      accion: 'editar',
      entidad: 'negocio',
      objetoId: id,
      detalle: `Dejó el plan con ${enPalabras(salida)}, sin cobrar, desde la consola de HiGestio`,
      datos: { sucursales: salida.sucursales, usuarios: salida.usuarios, packs: salida.packs },
    });
    this.logger.log(`Plataforma ${req.user.usuarioId} dejó adicionales en el negocio ${id}`);
    return salida;
  }
}

/** "1 sucursal, 2 personas y 0 packs adicionales": lo que dice la bitácora. */
function enPalabras({ sucursales, usuarios, packs }: { sucursales: number; usuarios: number; packs: number }): string {
  const de = (n: number, uno: string, varios: string) => `${n} ${n === 1 ? uno : varios}`;
  return `${de(sucursales, 'sucursal', 'sucursales')}, ${de(usuarios, 'persona', 'personas')} y ${de(packs, 'pack', 'packs')} adicionales`;
}
