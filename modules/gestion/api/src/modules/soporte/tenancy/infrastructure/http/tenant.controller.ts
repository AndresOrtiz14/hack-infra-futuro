import { Body, Controller, ForbiddenException, Get, NotFoundException, Param, Patch, Post, Req, UseGuards } from '@nestjs/common';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { Public } from '@shared/infrastructure/nest/public.decorator';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { RegistrarTenantUseCase } from '../../application/tenant/registrar-tenant.use-case';
import { ConsultarDisponibilidadSubdominioUseCase } from '../../application/tenant/consultar-disponibilidad-subdominio.use-case';
import { ResolverTenantPorSubdominioUseCase } from '../../application/tenant/resolver-tenant-por-subdominio.use-case';
import { ActivarPlanTenantUseCase } from '../../application/tenant/activar-plan-tenant.use-case';
import { CambiarRubroTenantUseCase } from '../../application/tenant/cambiar-rubro-tenant.use-case';
import { ConsultarTenantUseCase } from '../../application/tenant/consultar-tenant.use-case';
import { ConsultarPlanYConsumoUseCase } from '../../application/plan/consultar-plan-y-consumo.use-case';
import { CambiarPlanEnPruebaUseCase } from '../../application/plan/cambiar-plan-en-prueba.use-case';
import { SuspenderTenantUseCase } from '../../application/tenant/suspender-tenant.use-case';
import { CambiarSubdominioTenantUseCase } from '../../application/tenant/cambiar-subdominio-tenant.use-case';
import { VencerTrialsUseCase } from '../../application/tenant/vencer-trials.use-case';
import { RepararNegocioUseCase } from '../../application/tenant/reparar-negocio.use-case';
import { ConsultarMiPlanUseCase } from '../../application/plan/consultar-mi-plan.use-case';
import { ConsultarMisPagosDelPlanUseCase } from '../../application/plan/consultar-mis-pagos-del-plan.use-case';
import { AvisarVencimientoDelPlanUseCase } from '../../application/plan/avisar-vencimiento-del-plan.use-case';
import { PlataformaGuard } from '../nest/guards/plataforma.guard';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { RegistrarTenantDto } from './dto/registrar-tenant.dto';
import { preguntasParaElFront } from '../../domain/preguntas-del-alta';
import { ActivarPlanTenantDto } from './dto/activar-plan-tenant.dto';
import { CambiarPlanDePruebaDto } from './dto/cambiar-plan-de-prueba.dto';
import { CambiarSubdominioTenantDto } from './dto/cambiar-subdominio-tenant.dto';
import { CambiarRubroTenantDto } from './dto/cambiar-rubro-tenant.dto';

/**
 * Endpoints del ciclo de vida del tenant (empresas del SaaS). El controller solo
 * traduce HTTP ↔ caso de uso; las reglas viven en el dominio/aplicación.
 */
/**
 * EL ID DEL URL TIENE QUE SER EL DE LA PROPIA EMPRESA.
 *
 * Estas rutas reciben el negocio por la dirección y no por la sesión, que es
 * cómodo y es exactamente el problema: con solo saber el id de otra empresa,
 * cualquiera con sesión iniciada podía contratarle un plan, suspenderla,
 * mirarle los datos, o apuntarle un dominio propio a su información.
 *
 * El id de un tenant no es un secreto: viaja en el alta y lo ve cualquiera que
 * se registre. Así que la puerta se cierra acá, comparando contra la sesión.
 *
 * Ya estaba resuelto así en `cambiarRubro`; lo que faltaba era el resto.
 */
function exigirQueSeaLaPropia(id: string, accion: string): void {
  if (id !== TenantContext.currentTenantId()) {
    throw new ForbiddenException(`Solo puedes ${accion} tu propio negocio`);
  }
}

/**
 * Cuántos negocios se pueden crear por minuto desde una misma IP.
 *
 * El alta es pública por necesidad: es la puerta de entrada de un cliente
 * nuevo, y nadie puede autenticarse antes de tener empresa. Pero eso también
 * la deja abierta a que alguien la llame en bucle y nos llene la base de
 * negocios inventados. Tres por minuto no le molesta a nadie que se registre
 * de verdad, ni siquiera si se equivoca dos veces.
 *
 * En los TESTS se desactiva: la suite da de alta decenas de tenants seguidos.
 * En producción no: `tope()` ignora `THROTTLE_OFF` ahí.
 */
const ALTAS_POR_MINUTO = tope(3);

/**
 * Cuántas veces por minuto, desde una misma IP, se puede preguntar qué negocio
 * hay detrás de una dirección.
 *
 * La pregunta es pública por necesidad (la pantalla de entrar la hace antes de
 * tener sesión), pero sin tope sirve para recorrer nombres de a miles y armar
 * la lista de nuestros clientes con sus identificadores. Treinta por minuto le
 * sobra a cualquiera que esté entrando, aunque se equivoque varias veces.
 */
const RESOLUCIONES_POR_MINUTO = tope(30);

@ApiTags('tenancy')
@Controller('tenants')
export class TenantController {
  constructor(
    private readonly registrar: RegistrarTenantUseCase,
    private readonly resolverPorSub: ResolverTenantPorSubdominioUseCase,
    private readonly disponibilidad: ConsultarDisponibilidadSubdominioUseCase,
    private readonly activarPlan: ActivarPlanTenantUseCase,
    private readonly cambiarRubro: CambiarRubroTenantUseCase,
    private readonly consultar: ConsultarTenantUseCase,
    private readonly suspender: SuspenderTenantUseCase,
    private readonly cambiarSubdominio: CambiarSubdominioTenantUseCase,
    private readonly vencerTrials: VencerTrialsUseCase,
    private readonly planYConsumo: ConsultarPlanYConsumoUseCase,
    private readonly cambiarPlanEnPrueba: CambiarPlanEnPruebaUseCase,
    private readonly reparar: RepararNegocioUseCase,
    private readonly consultarMiPlan: ConsultarMiPlanUseCase,
    private readonly avisarVencimientos: AvisarVencimientoDelPlanUseCase,
    private readonly consultarMisPagos: ConsultarMisPagosDelPlanUseCase,
  ) {}

  /**
   * El plan del negocio y cuánto lleva usado.
   *
   * Va ANTES de `:id` porque Nest resuelve por orden: si no, `consumo` entraría
   * como el id de un tenant. Mismo motivo que `/sucursales/activa`.
   *
   * El tenant sale del contexto y no de la ruta a propósito: nadie tiene por
   * qué poder mirar el consumo de otra empresa pasando su id.
   */
  @Get('consumo')
  @RequiereModulo('config')
  @ApiOperation({ summary: 'El plan contratado y cuánto lleva usado el negocio' })
  consumoDelPlan() {
    return this.planYConsumo.execute(TenantContext.currentTenantId());
  }

  /**
   * El plan en una consulta liviana (O2-RF6): hasta cuándo, si puede vender y
   * qué aviso mostrar. Sin módulo a propósito: el aviso lo ve todo el que
   * entra, también el cajero. Antes de `:id`, como `consumo`.
   */
  @Get('mi-plan')
  @ModuloLibre()
  @ApiOperation({ summary: 'El plan del negocio de la sesión: vigencia, aviso, precios y pasarela' })
  miPlan() {
    return this.consultarMiPlan.execute(TenantContext.currentTenantId());
  }

  /**
   * LOS COBROS DEL PLAN QUE YA SE LE HICIERON AL NEGOCIO (O3-RF11): fecha,
   * monto, plan y con qué se pagó. Solo al administrador, que es el que paga;
   * al cajero los cobros del dueño no le corresponden. Antes de `:id`, como
   * `consumo` y `mi-plan`.
   *
   * `@PermitidoSinPlan` no hace falta (es una lectura y el guard solo mira lo
   * que escribe), y no pide módulo: es la pestaña Plan, que está para todos los
   * administradores.
   */
  @Get('mis-pagos')
  @ModuloLibre()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Los cobros del plan que se le hicieron al negocio de la sesión, del más nuevo al más viejo' })
  misPagosDelPlan() {
    return this.consultarMisPagos.execute(TenantContext.currentTenantId());
  }

  /**
   * Cambiar de plan mientras se está probando.
   *
   * El tenant sale del contexto y NO de la ruta: nadie tiene por qué poder
   * cambiarle el plan a otra empresa pasando su id. Mismo criterio que
   * `consumo`, y va antes que `:id` por el orden con que Nest resuelve.
   */
  @Patch('plan-de-prueba')
  @RequiereModulo('config')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Cambia el plan durante los días de prueba (no contrata ni termina el trial)' })
  cambiarPlanDePrueba(@Body() dto: CambiarPlanDePruebaDto) {
    return this.cambiarPlanEnPrueba.execute({
      tenantId: TenantContext.currentTenantId(),
      plan: dto.plan,
    });
  }

  /**
   * LAS PREGUNTAS DEL ALTA (24-10-2026): qué se le pregunta al que se registra,
   * qué deja marcado cada tipo de negocio y qué enciende cada respuesta, con
   * el nombre y el plan de cada módulo. Pública porque se pregunta antes de que
   * exista el negocio, y es la misma para todos: no dice nada de nadie. Con el
   * tope del módulo, como toda ruta pública. Antes de `:id`, como `consumo`.
   */
  @Get('preguntas-del-alta')
  @Public()
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'Las preguntas de Sí o No del registro y los módulos que enciende cada respuesta' })
  preguntasDelAlta() {
    return preguntasParaElFront();
  }

  @Post()
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: ALTAS_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Registra un tenant (en trial) y provisiona su configuración por rubro' })
  registrarTenant(@Body() dto: RegistrarTenantDto, @Req() req: { ip?: string }) {
    // La IP va para el captcha (#141): Cloudflare la usa para juzgar la respuesta.
    return this.registrar.execute({ ...dto, ip: req.ip ?? null });
  }

  /**
   * El barrido diario, a mano. Recorre TODOS los negocios, así que es de la
   * plataforma y de nadie más (issue #45, O4-RF8): antes lo podía disparar
   * cualquier usuario con sesión, un cajero incluido.
   */
  @Post('vencer-trials')
  @ModuloLibre()
  @UseGuards(PlataformaGuard)
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Corre el barrido diario: vence lo que pasó la gracia y avisa lo que está por vencer' })
  async vencer() {
    const { vencidos } = await this.vencerTrials.execute();
    const { avisados } = await this.avisarVencimientos.execute();
    return { vencidos, avisados };
  }

  /**
   * ¿Está libre esa dirección? Se pregunta mientras se escribe, en el registro.
   *
   * Va ANTES de `:id` por el mismo motivo que `consumo`: Nest resuelve por
   * orden y si no, `disponibilidad` entraría como el id de un tenant.
   *
   * Devuelve el MOTIVO y no solo un sí o un no: "tomado" se arregla eligiendo
   * otra, "reservado" no se arregla nunca, y "invalido" se arregla borrando el
   * carácter que sobra. Antes el registro lo deducía preguntando si existía el
   * negocio, y las reservadas le figuraban como libres hasta apretar el botón.
   */
  @Get('disponibilidad/:subdominio')
  @Public()
  // Sin `@Throttle` propio: vale el tope del módulo (10 por minuto por IP, en
  // `app.module.ts`), que alcanza porque la pantalla pregunta al dejar de tipear.
  @UseGuards(ThrottlerGuard)
  @ApiOperation({ summary: 'Si un subdominio está libre, tomado, reservado o mal escrito' })
  consultarDisponibilidad(@Param('subdominio') subdominio: string) {
    return this.disponibilidad.execute(subdominio);
  }

  @Get('por-subdominio/:subdominio')
  @Public()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: RESOLUCIONES_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Resuelve el id del tenant por su subdominio (para el login)' })
  async resolverPorSubdominio(@Param('subdominio') subdominio: string) {
    const tenant = await this.resolverPorSub.execute(subdominio);
    if (tenant == null) {
      throw new NotFoundException(`No existe el negocio "${subdominio}"`);
    }
    return tenant;
  }

  @Get(':id')
  // La acota `exigirQueSeaLaPropia`: solo el tenant de la sesión.
  @ModuloLibre()
  @ApiOperation({ summary: 'Consulta un tenant por id' })
  async consultarTenant(@Param('id') id: string) {
    exigirQueSeaLaPropia(id, 'consultar los datos de');
    const tenant = await this.consultar.execute({ id });
    if (tenant == null) {
      throw new NotFoundException('No encontramos ese negocio');
    }
    return tenant;
  }

  /**
   * Activar un plan sin pago es de la plataforma (O4-RF8): lo podía llamar el
   * admin del propio negocio y quedar activo sin pagar. Para dejar a alguien
   * pagando, la consola registra el pago (`POST /plataforma/negocios/:id/pagos`).
   */
  @Patch(':id/plan')
  @ModuloLibre()
  @UseGuards(PlataformaGuard)
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Activa un plan sin registrar pago (solo plataforma)' })
  activarPlanTenant(@Param('id') id: string, @Body() dto: ActivarPlanTenantDto) {
    return this.activarPlan.execute({ tenantId: id, plan: dto.plan });
  }

  // SIN DOMINIO PROPIO (16-09-2026): cada negocio entra por su subdominio
  // (`negocio.higestio.com`). Acá estaba `POST /tenants/:id/dominios`, que le
  // dejaba al admin de cualquier negocio apuntarle un hostname cualquiera a sus
  // datos. Se sacó entera: una puerta que ya no se ofrece no se deja abierta.

  /**
   * CAMBIARLE LA DIRECCIÓN AL NEGOCIO.
   *
   * Nada de lo que tiene adentro se mueve: todo cuelga del identificador, que
   * no cambia. Lo que sí se rompe es la dirección vieja, que deja de existir, y
   * con ella los enlaces de los correos ya enviados.
   *
   * Admin y sobre la empresa de la sesión, como el rubro: con el id del URL a
   * secas, cualquiera con sesión podría renombrarle la dirección a otro negocio
   * sabiendo su id, y dejarlo sin poder entrar.
   */
  @Patch(':id/subdominio')
  // La gatea el AdminGuard de abajo, no un módulo.
  @ModuloLibre()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Cambia la dirección (subdominio) del tenant de la sesión' })
  cambiarSubdominioTenant(@Param('id') id: string, @Body() dto: CambiarSubdominioTenantDto) {
    exigirQueSeaLaPropia(id, 'cambiarle la dirección a');
    return this.cambiarSubdominio.execute({ tenantId: id, subdominio: dto.subdominio });
  }

  /**
   * Cambiar el rubro NO es cosmético: reaplica el preset y reescribe los colores
   * y las cinco palabras que el cliente configuró a mano.
   *
   * Va con `AdminGuard` y **sobre el tenant de la sesión**, no sobre el id del
   * URL. Antes cualquier usuario con sesión iniciada —incluso de OTRA empresa—
   * podía dejarle la app de otro color y con las palabras cambiadas a cualquier
   * tenant, con solo saber su id.
   */
  @Patch(':id/rubro')
  // La gatea el AdminGuard de abajo, no un módulo.
  @ModuloLibre()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Cambia el rubro del tenant de la sesión y reaplica el preset a su configuración' })
  cambiarRubroTenant(@Param('id') id: string, @Body() dto: CambiarRubroTenantDto) {
    const tenantDeLaSesion = TenantContext.currentTenantId();
    if (id !== tenantDeLaSesion) {
      throw new ForbiddenException('Solo puedes cambiar el rubro de tu propio negocio');
    }
    return this.cambiarRubro.execute({ tenantId: tenantDeLaSesion, rubro: dto.rubro });
  }

  /** Suspender es de la plataforma, no del negocio (O2-RN4, O4-RF8). */
  @Post(':id/suspension')
  @ModuloLibre()
  @UseGuards(PlataformaGuard)
  @PermitidoSinPlan()
  @ApiOperation({ summary: 'Suspende el tenant (solo plataforma)' })
  suspenderTenant(@Param('id') id: string) {
    return this.suspender.execute({ tenantId: id });
  }

  /**
   * REPARAR UN NEGOCIO QUE NACIÓ A MEDIAS: vuelve a emitir los eventos de
   * siembra (`tenant.creado` y un `sucursal.abierta` por local activo) para
   * completar lo que el alta dejó sin sembrar — cuentas, categorías de gasto,
   * Consumidor Final, caja y fichas de stock del local. Los handlers son
   * idempotentes (verificado en `RepararNegocioUseCase`), así que apretarlo
   * dos veces no duplica nada.
   *
   * Admin y sobre la propia empresa, como todo lo delicado de esta ruta. El
   * contexto de la sesión ES el negocio a reparar (lo garantiza
   * `exigirQueSeaLaPropia`), que es lo que el buzón usa para estampar el
   * tenant de las filas.
   */
  @Post(':id/reparacion')
  // Sin módulo y dicho: sin esto el `ModuloGuard` la cerraba para todos (13-11-2026).
  @ModuloLibre()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Re-emite los eventos de siembra del negocio (idempotente)' })
  repararNegocio(@Param('id') id: string) {
    exigirQueSeaLaPropia(id, 'reparar');
    return this.reparar.execute({ tenantId: id });
  }
}
