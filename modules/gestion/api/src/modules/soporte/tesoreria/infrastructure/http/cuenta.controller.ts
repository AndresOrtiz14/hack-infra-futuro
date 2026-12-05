import { BadRequestException, Body, Controller, Get, Param, Patch, Post, Put, Query, Req, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { CrearCuentaUseCase } from '../../application/cuenta/crear-cuenta.use-case';
import { ElegirCuentaPrincipalUseCase } from '../../application/cuenta/elegir-cuenta-principal.use-case';
import { EliminarCuentaUseCase } from '../../application/cuenta/eliminar-cuenta.use-case';
import { ConfirmarConClaveDto } from './dto/confirmar-con-clave.dto';
import { CambiarCategoriaDto } from './dto/cambiar-categoria.dto';
import { CambiarCategoriaDeCuentaUseCase } from '../../application/cuenta/cambiar-categoria-de-cuenta.use-case';
import { LevantarPlataDto } from './dto/levantar-plata.dto';
import { LevantarPlataUseCase } from '../../application/cuenta/levantar-plata.use-case';
import { TopesDelCajonDto } from './dto/topes-del-cajon.dto';
import { AjustarTopesDelCajonUseCase } from '../../application/cuenta/ajustar-topes-del-cajon.use-case';
import { ListarCuentasActivasUseCase, sinLaPlata } from '../../application/cuenta/listar-cuentas-activas.use-case';
import { ConsultarCuentaUseCase } from '../../application/cuenta/consultar-cuenta.use-case';
import { cuentaACiegas, movimientosACiegas } from '../../application/caja-a-ciegas';
import { ActivarCuentaUseCase } from '../../application/cuenta/activar-cuenta.use-case';
import { DesactivarCuentaUseCase } from '../../application/cuenta/desactivar-cuenta.use-case';
import { AplicarMovimientoCuentaUseCase } from '../../application/cuenta/aplicar-movimiento-cuenta.use-case';
import { AnotarRedondeoDeEfectivoUseCase } from '../../application/cuenta/anotar-redondeo-de-efectivo.use-case';
import { ListarMovimientosCuentaUseCase } from '../../application/cuenta/listar-movimientos-cuenta.use-case';
import { CrearCuentaDto } from './dto/crear-cuenta.dto';
import { AplicarMovimientoCuentaDto } from './dto/aplicar-movimiento-cuenta.dto';
import { RedondeoDeEfectivoDto } from './dto/redondeo-de-efectivo.dto';
import { GuardarDestinoPorMedioDto } from './dto/destino-por-medio.dto';
import { ConsultarDestinoPorMedioUseCase, GuardarDestinoPorMedioUseCase } from '../../application/cuenta/destino-por-medio.use-cases';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, pesos, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { LocalDeLaCuentaQuery } from '../persistence/typeorm/local-de-la-cuenta.query';
import { RegistrarAbonoTarjetaDto } from './dto/abono-tarjeta.dto';
import { RetirarDelCajonDto } from './dto/retirar-del-cajon.dto';
import { RetirarDelCajonUseCase } from '../../application/cuenta/retirar-del-cajon.use-case';
import { AnularRetiroDelCajonUseCase } from '../../application/cuenta/anular-retiro-del-cajon.use-case';
import { fechaLocalDesde } from '../../application/fecha-local';
import { RegistrarAbonoTarjetaUseCase } from '../../application/cuenta/registrar-abono-tarjeta.use-case';
import { AnularAbonoTarjetaUseCase } from '../../application/cuenta/anular-abono-tarjeta.use-case';
import { AnularAbonoTarjetaDto } from './dto/anular-abono-tarjeta.dto';
import { AjustarSaldoDto } from './dto/ajustar-saldo.dto';
import { TransferirEntreCuentasDto } from './dto/transferir-entre-cuentas.dto';
import { PlataEntreLocalesDto } from './dto/plata-entre-locales.dto';
import { LlevarPlataAOtroLocalUseCase } from '../../application/cuenta/llevar-plata-a-otro-local.use-case';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { CajasDeLosLocalesPort } from '../../application/ports/cajas-de-los-locales.port';
import { GastoDelCajonDto } from './dto/gasto-del-cajon.dto';
import { PagarGastoDelCajonUseCase } from '../../application/cuenta/pagar-gasto-del-cajon.use-case';
import { RegistroDeGastosPort } from '../../application/ports/registro-de-gastos.port';
import { AjustarSaldoDeCuentaUseCase } from '../../application/cuenta/ajustar-saldo-de-cuenta.use-case';
import { AnularAjusteDeCuentaUseCase } from '../../application/cuenta/anular-ajuste-de-cuenta.use-case';
import { ConsultarConciliacionTarjetaUseCase } from '../../application/cuenta/consultar-conciliacion-tarjeta.use-case';
import { ConsultarTarjetaPorDiaUseCase } from '../../application/cuenta/consultar-tarjeta-por-dia.use-case';
import { ConsultarCajaAbiertaUseCase } from '../../application/cierre-caja/consultar-caja-abierta.use-case';
import { diaChileno } from '@shared/domain/dia-chileno';
import { VentaCobradaEnEfectivoPort } from '../../application/ports/venta-cobrada-en-efectivo.port';
import { RedondeoSinVentaEnEfectivoException } from '../../tesoreria.exceptions';

/**
 * Cuántas veces por minuto, desde una IP, se puede mandar la clave de
 * supervisor. El tope de verdad es por usuario (cinco claves malas y espera,
 * en identidad); este frena al que reparte el intento entre varias sesiones
 * desde el mismo lugar. Mismo valor en `cierre-caja.controller.ts`.
 */
const CLAVES_DE_SUPERVISOR_POR_MINUTO = tope(10);

/**
 * Endpoints de las cuentas de dinero (caja, banco, billetera) del tenant activo
 * (lo resuelve el AuthContextMiddleware). El controller solo traduce HTTP ↔ caso de uso.
 */
@ApiTags('tesoreria')
@RequiereModulo('tesoreria')
@Controller('cuentas')
export class CuentaController {
  constructor(
    private readonly crear: CrearCuentaUseCase,
    private readonly listar: ListarCuentasActivasUseCase,
    private readonly consultar: ConsultarCuentaUseCase,
    private readonly activar: ActivarCuentaUseCase,
    private readonly desactivar: DesactivarCuentaUseCase,
    private readonly aplicarMovimiento: AplicarMovimientoCuentaUseCase,
    private readonly listarMovimientos: ListarMovimientosCuentaUseCase,
    private readonly elegirPrincipal: ElegirCuentaPrincipalUseCase,
    private readonly eliminar: EliminarCuentaUseCase,
    private readonly cambiarCategoriaDeCuenta: CambiarCategoriaDeCuentaUseCase,
    private readonly levantar: LevantarPlataUseCase,
    private readonly ajustarTopes: AjustarTopesDelCajonUseCase,
    private readonly consultarDestinos: ConsultarDestinoPorMedioUseCase,
    private readonly guardarDestinos: GuardarDestinoPorMedioUseCase,
    private readonly registrarAbono: RegistrarAbonoTarjetaUseCase,
    private readonly anularAbono: AnularAbonoTarjetaUseCase,
    private readonly conciliacionTarjeta: ConsultarConciliacionTarjetaUseCase,
    private readonly tarjetaPorDia: ConsultarTarjetaPorDiaUseCase,
    private readonly retirar: RetirarDelCajonUseCase,
    private readonly anularRetiro: AnularRetiroDelCajonUseCase,
    private readonly anotarRedondeoDeEfectivo: AnotarRedondeoDeEfectivoUseCase,
    private readonly locales: LocalDeLaCuentaQuery,
    private readonly ajustarSaldo: AjustarSaldoDeCuentaUseCase,
    private readonly anularAjuste: AnularAjusteDeCuentaUseCase,
    private readonly pagarGastoDelCajon: PagarGastoDelCajonUseCase,
    private readonly registroDeGastos: RegistroDeGastosPort,
    private readonly cajaAbierta: ConsultarCajaAbiertaUseCase,
    /** Llevar plata de un local a otro (24-10-2026). Opcional para las pruebas de antes. */
    private readonly entreLocales?: LlevarPlataAOtroLocalUseCase,
    private readonly cajasDeLosLocales?: CajasDeLosLocalesPort,
    /** Para el redondeo: que sea de una venta cobrada en efectivo (12-11). */
    private readonly ventasEnEfectivo?: VentaCobradaEnEfectivoPort,
  ) {}

  /**
   * A QUÉ CUENTA VA CADA MEDIO DE PAGO (C1). Va ANTES de `:id/...` para que
   * Nest no lo confunda con el id de una cuenta llamada "destino-por-medio".
   */
  @Post('abonos-tarjeta')
  @ApiOperation({
    summary: 'Registra el abono de Transbank: transfiere lo abonado de "por cobrar" al banco y la comisión como gasto',
  })
  registrarAbonoTarjeta(@Body() dto: RegistrarAbonoTarjetaDto) {
    return this.registrarAbono.execute({
      montoAbonado: dto.montoAbonado,
      fecha: fechaLocalDesde(dto.fecha),
      desde: dto.desde ? fechaLocalDesde(dto.desde) : null,
      hasta: dto.hasta ? fechaLocalDesde(dto.hasta) : null,
      montoConciliado: dto.montoConciliado ?? null,
      medio: dto.medio ?? null,
      origenId: dto.origenId ?? null,
      destinoId: dto.destinoId,
      clave: dto.clave,
    });
  }

  /**
   * ANULAR UN DEPÓSITO MAL ANOTADO, con la clave de un administrador y un
   * motivo: la plata vuelve del banco a "por cobrar", la comisión sale de
   * Gastos y los días que cubría quedan libres para el depósito correcto.
   */
  @Post('abonos-tarjeta/:id/anulacion')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Anula un depósito de la máquina de tarjetas (clave de admin y motivo): devuelve la plata a "por cobrar" y anula su comisión' })
  // Del cuerpo solo el motivo: ahí también viaja la clave del administrador.
  @Auditar({
    que: 'caja.deposito-anulado',
    accion: 'anular',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ body, respuesta }) =>
      `Anuló el ${(texto(campo(respuesta, 'descripcion')) || 'depósito del banco').replace(/^D/, 'd')} por ${pesos(campo(respuesta, 'montoAbonado'))} con clave de administrador: ${texto(body.motivo)}`,
    datos: ({ params, body }) => ({ abonoId: params.id, motivo: texto(body.motivo) }),
    claveUnica: ({ params }) => `caja.deposito-anulado:${params.id}`,
  })
  anularAbonoTarjeta(@Param('id') id: string, @Body() dto: AnularAbonoTarjetaDto) {
    return this.anularAbono.execute({ abonoId: id, clave: dto.clave, motivo: dto.motivo });
  }

  /**
   * PASAR PLATA ENTRE DOS CUENTAS CUALESQUIERA: banco a caja, caja chica a
   * banco. La pantalla solo dejaba sacar desde la caja principal, así que
   * traer sencillo del banco se anotaba como dos movimientos sueltos (o no se
   * anotaba). Es la misma transferencia atómica de la levantada, con motivo
   * obligatorio y en la bitácora.
   */
  @Post('transferencias')
  @ApiOperation({ summary: 'Pasa plata de una cuenta del negocio a otra, con motivo (transferencia atómica)' })
  @Auditar({
    que: 'caja.transferencia',
    accion: 'otro',
    entidad: 'cuenta',
    objetoId: ({ body }) => texto(body.origenId),
    detalle: ({ body, respuesta }) =>
      `Pasó ${pesos(body.monto)} de ${texto(campo(respuesta, 'origen')) || 'una cuenta'} a ${texto(campo(respuesta, 'destino')) || 'otra'}: ${texto(body.motivo)}`,
    datos: ({ body }) => ({ monto: body.monto, origenId: body.origenId, destinoId: body.destinoId, motivo: texto(body.motivo) }),
    claveUnica: ({ body }) =>
      body.claveDeTransferencia ? `caja.transferencia:${texto(body.claveDeTransferencia)}` : null,
  })
  async transferirEntreCuentas(@Body() dto: TransferirEntreCuentasDto, @Req() req: ConUsuario) {
    const respuesta = await this.levantar.execute({
      aCiegas: !req.user?.esAdmin,
      origenId: dto.origenId,
      destinoId: dto.destinoId,
      monto: dto.monto,
      motivo: dto.motivo,
      claveDeLevantada: dto.claveDeTransferencia ? `traspaso:${dto.claveDeTransferencia}` : undefined,
      motivoObligatorio: true,
    });
    return this.sinSaldoDelCajon(req, respuesta, [
      { campo: 'saldoOrigen', cuentaId: dto.origenId },
      { campo: 'saldoDestino', cuentaId: dto.destinoId },
    ]);
  }

  /**
   * LLEVAR PLATA DE UN LOCAL A OTRO (24-10-2026): una salida en la caja de un
   * local y la entrada en la del otro, como un solo movimiento con su local de
   * cada lado, con la clave de un administrador y en la bitácora. Ver
   * `LlevarPlataAOtroLocalUseCase`.
   *
   * Se corre mirando todos los locales a propósito: la caja del otro local no
   * se ve desde este, y cada movimiento se anota con el local de su caja. El
   * caso de uso igual exige que, parado en un local, la plata salga de ese.
   */
  /**
   * Las cajas de los OTROS locales, para elegir adónde llevar la plata
   * (24-10-2026). Sin saldos: el del otro cajón no es de quien la lleva.
   * Va antes de cualquier `:id` por el orden de resolución de Nest.
   */
  @Get('cajas-de-otros-locales')
  @ApiOperation({ summary: 'Las cajas de los otros locales abiertos (sin saldo), para llevarles plata' })
  async cajasDeOtrosLocales() {
    return (await this.cajasDeLosLocales?.cajas(SucursalContext.filtro())) ?? [];
  }

  @Post('entre-locales')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Lleva plata de la caja de un local a la de otro (clave de admin y motivo)' })
  // Del cuerpo nunca la clave: va el monto, los locales y el motivo.
  @Auditar({
    que: 'caja.entre-locales',
    accion: 'otro',
    entidad: 'cuenta',
    objetoId: ({ body }) => texto(body.origenId),
    detalle: ({ body, respuesta }) =>
      `Llevó ${pesos(body.monto)} de ${texto(campo(respuesta, 'localOrigen')) || 'un local'} a ${
        texto(campo(respuesta, 'localDestino')) || 'otro'
      } con clave de administrador: ${texto(body.motivo)}`,
    datos: ({ body }) => ({ monto: body.monto, origenId: body.origenId, destinoId: body.destinoId, motivo: texto(body.motivo) }),
    claveUnica: ({ body }) => (body.claveDeTraslado ? `caja.entre-locales:${texto(body.claveDeTraslado)}` : null),
  })
  async llevarPlataAOtroLocal(@Body() dto: PlataEntreLocalesDto, @Req() req: ConUsuario) {
    if (this.entreLocales === undefined) throw new BadRequestException('No disponible');
    const localDeLaSesion = SucursalContext.filtro();
    const respuesta = await SucursalContext.run({ tipo: 'consolidado' }, () =>
      this.entreLocales!.execute({
        origenId: dto.origenId,
        destinoId: dto.destinoId,
        monto: dto.monto,
        motivo: dto.motivo,
        claveAdmin: dto.claveAdmin,
        claveDeTraslado: dto.claveDeTraslado,
        localDeLaSesion,
        aCiegas: !req.user?.esAdmin,
      }),
    );
    // Las dos son cajones (y la del otro local no se ve desde este): quien no
    // es administrador no se lleva ningún saldo.
    return req.user?.esAdmin ? respuesta : { ...respuesta, saldoOrigen: null, saldoDestino: null };
  }

  /**
   * Las categorías de gasto, para el "Sacar plata" de la caja: el cajero suele
   * tener Caja y no Gastos, y sin esto no podría elegir en qué se gastó.
   */
  @Get('categorias-de-gasto')
  @ApiOperation({ summary: 'Las categorías de gasto activas (para pagar un gasto con la plata del cajón)' })
  categoriasDeGasto() {
    return this.registroDeGastos.listarCategorias();
  }

  /**
   * Solo el administrador (24-10-2026): lo vendido con tarjeta de hoy es justo
   * lo que el cajero cuenta a ciegas al cerrar. Escondido solo en la pantalla,
   * el número igual se leía por la API.
   */
  @Get('conciliacion-tarjeta')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Conciliación de tarjeta del período: vendido, abonado, comisión, % y pendiente (solo administrador)' })
  @ApiQuery({ name: 'desde', required: true })
  @ApiQuery({ name: 'hasta', required: true })
  conciliacionDeTarjeta(@Query('desde') desde: string, @Query('hasta') hasta: string) {
    return this.conciliacionTarjeta.execute(fechaLocalDesde(desde), fechaLocalDesde(hasta));
  }

  /**
   * LA TARJETA DÍA POR DÍA: cada día con ventas de débito o crédito, si ya
   * llegó el depósito y lo que se atrasó. Sin parámetros, el último mes.
   *
   * Solo el administrador (24-10-2026): la fila de hoy es lo vendido con
   * tarjeta del turno, que el cajero cuenta a ciegas.
   */
  @Get('tarjeta-por-dia')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Lo vendido con tarjeta cada día, si ya llegó al banco y lo atrasado (más de N días hábiles; solo administrador)' })
  @ApiQuery({ name: 'desde', required: false, description: 'AAAA-MM-DD (por defecto, 35 días atrás)' })
  @ApiQuery({ name: 'hasta', required: false, description: 'AAAA-MM-DD (por defecto, hoy)' })
  @ApiQuery({ name: 'diasHabiles', required: false, description: 'Días hábiles de espera antes de marcarlo atrasado (por defecto 2)' })
  tarjetaDiaPorDia(@Query('desde') desde?: string, @Query('hasta') hasta?: string, @Query('diasHabiles') diasHabiles?: string) {
    const dia = (texto?: string) => (texto && /^\d{4}-\d{2}-\d{2}$/.test(texto) ? texto : null);
    const espera = diasHabiles !== undefined && diasHabiles !== '' && Number.isFinite(Number(diasHabiles)) ? Number(diasHabiles) : null;
    return this.tarjetaPorDia.execute({ hoy: diaChileno(new Date()), desde: dia(desde), hasta: dia(hasta), diasHabiles: espera });
  }

  @Get('destino-por-medio')
  @RequiereModulo('tesoreria', 'ventas')
  @ApiOperation({ summary: 'A qué cuenta entra cada medio de pago en el local activo' })
  destinoPorMedio() {
    return this.consultarDestinos.execute();
  }

  /**
   * LO QUE DECIDE ADÓNDE VA LA PLATA ES DEL ADMINISTRADOR (auditoría del 12-11).
   * Con solo el permiso de Caja, un cajero mandaba el efectivo a otra cuenta, o
   * borraba el mapa y dejaba al local sin poder cobrar, sin clave ni rastro.
   * Lo mismo crear una cuenta con saldo, reactivarla y mover los topes.
   */
  @Put('destino-por-medio')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Reemplaza el mapa medio → cuenta del local activo (el efectivo exige una cuenta de tipo caja; solo administrador)' })
  @Auditar({
    que: 'caja.destino-por-medio',
    accion: 'editar',
    entidad: 'cuenta',
    detalle: () => 'Cambió a qué cuenta entra cada medio de pago',
    datos: ({ body }) => ({ destinos: body.destinos }),
  })
  async guardarDestinoPorMedio(@Body() dto: GuardarDestinoPorMedioDto) {
    await this.guardarDestinos.execute({ destinos: dto.destinos });
    return this.consultarDestinos.execute();
  }

  /**
   * TAMBIÉN PARA GASTOS: sin esta lista no se puede anotar un gasto.
   *
   * La pantalla de Gastos pregunta de qué cuenta sale la plata, y con la lista
   * vacía el formulario contestaba "Crea una cuenta en Caja antes de anotar
   * gastos" a alguien que SÍ tenía el permiso de Gastos y que, además, veía esa
   * misma cuenta cuando entraba el dueño. El permiso estaba dado y la pantalla
   * no servía para nada.
   *
   * PERO AL QUE ENTRA SOLO POR GASTOS SE LE CONTESTA SIN LA PLATA (`sinLaPlata`):
   * nombrar la cuenta no es mirar el saldo del banco. Ventas sigue viendo el
   * saldo como antes, porque la ficha "Saldo en caja" del Resumen es suya.
   */
  @Get()
  @RequiereModulo('tesoreria', 'ventas', 'gastos')
  @ApiOperation({
    summary: 'Lista las cuentas activas del tenant (sin saldos para quien entra solo por Gastos; sin el del cajón para quien no es admin)',
  })
  async listarActivas(@Req() req: { user?: { esAdmin: boolean; modulos: string[] } }) {
    const cuentas = await this.listar.execute();
    // De qué local es cada una (`null` = del negocio). Desde "Todos los
    // locales" el gasto pagado con una caja queda en el local de esa caja, y la
    // pantalla tiene que poder decir cuál es.
    const locales = await this.locales.localesDe(cuentas.map((c) => c.id));
    const conLocal = cuentas.map((c) => ({ ...c, sucursalId: locales.get(c.id) ?? null }));
    if (req.user?.esAdmin) return conLocal;
    // El que ve la plata pero no es administrador (el cajero con Caja o
    // Ventas) ve el banco, pero no el saldo del cajón: es lo que debería
    // haber, y cuenta a ciegas (ver `caja-a-ciegas.ts`).
    return veLaPlata(req.user)
      ? conLocal.map(cuentaACiegas)
      : conLocal.map((c) => ({ ...sinLaPlata(c), sucursalId: c.sucursalId }));
  }

  @Get(':id/movimientos')
  @ApiOperation({
    summary:
      'Kardex de la cuenta, del más reciente al más antiguo (de un cajón, a quien no es admin: sin saldos, y con el turno abierto sin el monto de las ventas)',
  })
  @ApiQuery({
    name: 'desde',
    required: false,
    description: 'Instante ISO (por ejemplo, la apertura del turno). Solo los movimientos de ahí en adelante.',
  })
  async listarMovimientosCuenta(@Param('id') id: string, @Req() req: ConUsuario, @Query('desde') desde?: string) {
    const movimientos = await this.listarMovimientos.execute(id, desde ? { desde: instanteDesde(desde) } : undefined);
    if (!(await this.esCajonACiegas(id, req))) return movimientos;
    const turno = await this.cajaAbierta.execute(id);
    return movimientosACiegas(movimientos, turno ? new Date(turno.fecha) : null);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Consulta una cuenta por id (sin el saldo del cajón para quien no es admin)' })
  async consultarCuenta(@Param('id') id: string, @Req() req: ConUsuario) {
    const cuenta = await this.consultar.execute({ id });
    return cuenta !== null && !req.user?.esAdmin ? cuentaACiegas(cuenta) : cuenta;
  }

  /**
   * ¿La respuesta va a ciegas? Sí cuando quien pregunta no es administrador y
   * la cuenta es un cajón. Lo que devuelven sacar, pasar o poner plata trae el
   * saldo que queda: con sacar $1 se leía lo que debería haber.
   */
  private async esCajonACiegas(cuentaId: string, req: ConUsuario): Promise<boolean> {
    if (req.user?.esAdmin) return false;
    return (await this.consultar.execute({ id: cuentaId }))?.tipo === 'caja';
  }

  /** Lo que devuelve un movimiento de plata, sin los saldos de los cajones para quien no es admin. */
  private async sinSaldoDelCajon<T extends object>(
    req: ConUsuario,
    respuesta: T,
    saldos: Array<{ campo: keyof T & string; cuentaId: string }>,
  ): Promise<T> {
    let resultado: T = respuesta;
    for (const { campo, cuentaId } of saldos) {
      if (await this.esCajonACiegas(cuentaId, req)) resultado = { ...resultado, [campo]: null };
    }
    return resultado;
  }

  @Post()
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Crea una cuenta de dinero para el tenant (solo administrador)' })
  @Auditar({
    que: 'caja.cuenta-creada',
    accion: 'crear',
    entidad: 'cuenta',
    objetoId: ({ respuesta }) => texto(campo(respuesta, 'id')),
    detalle: ({ body }) =>
      `Creó la cuenta ${texto(body.nombre)} (${texto(body.tipo).replace(/_/g, ' ')})${
        Number(body.saldoInicial) > 0 ? ` con ${pesos(body.saldoInicial)} de saldo inicial` : ''
      }`,
    datos: ({ body }) => ({ nombre: texto(body.nombre), tipo: texto(body.tipo), saldoInicial: body.saldoInicial ?? 0 }),
  })
  crearCuenta(@Body() dto: CrearCuentaDto) {
    return this.crear.execute({ ...dto });
  }

  // SIN AdminGuard a propósito: la autorización es la CLAVE de un admin, no
  // el rol de la sesión. Así el jefe aprueba sobre la sesión del cajero sin
  // cerrar nada (autorización de supervisor); el caso de uso rechaza con 409
  // cualquier clave que no sea de un admin activo.
  @Patch(':id/principal')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Marca esta caja como la principal del mostrador (clave de admin)' })
  hacerPrincipal(@Param('id') id: string, @Body() dto: ConfirmarConClaveDto) {
    return this.elegirPrincipal.execute({ cuentaId: id, clave: dto.clave });
  }

  @Post(':id/eliminacion')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Elimina la cuenta de la operación diaria (clave de admin; exige saldo $0)' })
  eliminarCuenta(@Param('id') id: string, @Body() dto: ConfirmarConClaveDto) {
    return this.eliminar.execute({ cuentaId: id, clave: dto.clave });
  }

  @Post(':id/retiros')
  @ApiOperation({ summary: 'Saca plata del cajón con motivo (salida de efectivo del turno abierto)' })
  @Auditar({
    que: 'caja.retiro',
    accion: 'otro',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) => `Sacó ${pesos(body.monto)} del cajón: ${texto(body.motivo)}`,
    datos: ({ body }) => ({ monto: body.monto, motivo: texto(body.motivo) }),
    // El reintento con la misma clave el caso de uso lo reconoce como "ya
    // estaba": tampoco se anota dos veces.
    claveUnica: ({ params, body }) => (body.claveDeRetiro ? `caja.retiro:${params.id}:${texto(body.claveDeRetiro)}` : null),
  })
  async retirarDelCajon(@Param('id') id: string, @Body() dto: RetirarDelCajonDto, @Req() req: ConUsuario) {
    const respuesta = await this.retirar.execute({ cuentaId: id, ...dto, aCiegas: !req.user?.esAdmin });
    return this.sinSaldoDelCajon(req, respuesta, [{ campo: 'saldo', cuentaId: id }]);
  }

  /**
   * SACAR PLATA PARA UN GASTO DEL NEGOCIO: queda en Gastos con su categoría y
   * es ese gasto el que descuenta el cajón, una sola vez. La bitácora la anota
   * el evento `gasto.registrado`, como todo gasto (una acción, una forma).
   */
  @Post(':id/gastos-del-cajon')
  @ApiOperation({ summary: 'Paga un gasto del negocio con la plata del cajón (queda en Gastos; descuenta el cajón una vez)' })
  gastoDelCajon(@Param('id') id: string, @Body() dto: GastoDelCajonDto, @Req() req: ConUsuario) {
    return this.pagarGastoDelCajon.execute({ cuentaId: id, ...dto, aCiegas: !req.user?.esAdmin });
  }

  /**
   * Un "Saqué plata" mal anotado se anula con un movimiento de reversa, nunca
   * borrándolo. Solo del turno abierto, y una vez.
   */
  @Post(':id/retiros/:movimientoId/anulacion')
  @ApiOperation({ summary: 'Anula un retiro del turno abierto con un movimiento de reversa (no borra nada)' })
  @Auditar({
    que: 'caja.retiro-anulado',
    accion: 'anular',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) => `Anuló un retiro: ${texto(campo(respuesta, 'concepto'))}`,
    datos: ({ params }) => ({ movimientoId: params.movimientoId }),
    // Un retiro se anula una vez; el segundo intento ya no anota nada.
    claveUnica: ({ params }) => `caja.retiro-anulado:${params.movimientoId}`,
  })
  async anularRetiroDelCajon(@Param('id') id: string, @Param('movimientoId') movimientoId: string, @Req() req: ConUsuario) {
    const respuesta = await this.anularRetiro.execute({ cuentaId: id, movimientoId });
    return this.sinSaldoDelCajon(req, respuesta, [{ campo: 'saldo', cuentaId: id }]);
  }

  @Post(':id/levantadas')
  @ApiOperation({ summary: 'Levanta plata del cajón a otra cuenta del negocio (transferencia atómica)' })
  @Auditar({
    que: 'caja.a-otra-cuenta',
    accion: 'otro',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) => `Sacó ${pesos(body.monto)} a otra cuenta${texto(body.motivo) ? `: ${texto(body.motivo)}` : ''}`,
    datos: ({ body }) => ({ monto: body.monto, destinoId: body.destinoId, motivo: texto(body.motivo) || null }),
    claveUnica: ({ params, body }) =>
      body.claveDeLevantada ? `caja.a-otra-cuenta:${params.id}:${texto(body.claveDeLevantada)}` : null,
  })
  async levantarPlata(@Param('id') id: string, @Body() dto: LevantarPlataDto, @Req() req: ConUsuario) {
    const respuesta = await this.levantar.execute({ origenId: id, ...dto, aCiegas: !req.user?.esAdmin });
    return this.sinSaldoDelCajon(req, respuesta, [
      { campo: 'saldoOrigen', cuentaId: id },
      { campo: 'saldoDestino', cuentaId: dto.destinoId },
    ]);
  }

  @Patch(':id/topes')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Fondo fijo y tope de efectivo del cajón (null apaga cada uno; solo administrador)' })
  @Auditar({
    que: 'caja.topes',
    accion: 'editar',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: () => 'Cambió el fondo fijo o el tope de efectivo de una caja',
    datos: ({ body }) => ({ fondoFijo: body.fondoFijo, topeDeEfectivo: body.topeDeEfectivo }),
  })
  ajustarTopesDelCajon(@Param('id') id: string, @Body() dto: TopesDelCajonDto) {
    return this.ajustarTopes.execute({ cuentaId: id, ...dto });
  }

  @Patch(':id/categoria')
  @ApiOperation({ summary: 'Cambia (o quita, con null) la categoría de uso de la cuenta' })
  cambiarCategoria(@Param('id') id: string, @Body() dto: CambiarCategoriaDto) {
    return this.cambiarCategoriaDeCuenta.execute({ cuentaId: id, categoriaId: dto.categoriaId ?? null });
  }

  @Patch(':id/activar')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Reactiva una cuenta desactivada (solo administrador)' })
  @Auditar({
    que: 'caja.cuenta-activada',
    accion: 'estado',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: () => 'Reactivó una cuenta',
  })
  activarCuenta(@Param('id') id: string) {
    return this.activar.execute({ cuentaId: id });
  }

  /**
   * Desactivar es lo mismo que eliminar (la cuenta sale de la operación diaria),
   * así que pide la misma clave de administrador. Antes cualquiera con Caja la
   * apagaba sin clave, por esta puerta lateral.
   */
  @Patch(':id/desactivar')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_SUPERVISOR_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Desactiva una cuenta (clave de admin; solo con saldo $0)' })
  @Auditar({
    que: 'caja.cuenta-desactivada',
    accion: 'estado',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: () => 'Desactivó una cuenta con clave de administrador',
  })
  desactivarCuenta(@Param('id') id: string, @Body() dto: ConfirmarConClaveDto) {
    return this.desactivar.execute({ cuentaId: id, clave: dto.clave });
  }

  /**
   * EL MOVIMIENTO GENÉRICO, SOLO PARA EL ADMINISTRADOR.
   *
   * Mueve cualquier cifra, con cualquier concepto y el medio que se quiera, sin
   * motivo, sin turno abierto y sin anulación. Con el módulo Caja un cajero
   * sacaba plata del cajón por acá y el cuadre no la veía. Ninguna pantalla lo
   * usa con este servidor: el poner o sacar plata va por `:id/ajustes` (motivo,
   * turno y anulable), el ajuste al abrir lo hace `POST /cierre-caja` con lo
   * contado y las monedas del redondeo van por `:id/redondeos`. Se deja para el
   * administrador (y queda en la bitácora) para no romper a quien lo llame.
   */
  @Post(':id/movimientos')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Aplica un movimiento libre (ingreso/egreso) al saldo de la cuenta (solo administrador)' })
  @Auditar({
    que: 'caja.movimiento',
    accion: 'otro',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) =>
      `${Number(body.delta) < 0 ? 'Sacó' : 'Puso'} ${pesos(Math.abs(Number(body.delta)))}: ${texto(body.concepto)}`,
    datos: ({ body }) => ({ delta: body.delta, concepto: texto(body.concepto) }),
    claveUnica: ({ params, body }) => (body.referenciaId ? `caja.movimiento:${params.id}:${texto(body.referenciaId)}` : null),
  })
  aplicarMovimientoCuenta(@Param('id') id: string, @Body() dto: AplicarMovimientoCuentaDto) {
    return this.aplicarMovimiento.execute({ cuentaId: id, ...dto });
  }

  /** PONER O SACAR PLATA de una cuenta, con motivo obligatorio. En una caja, solo con el turno abierto. */
  @Post(':id/ajustes')
  @ApiOperation({ summary: 'Pone o saca plata de una cuenta con motivo (anulable; en una caja, del turno abierto)' })
  @Auditar({
    que: 'caja.ajuste',
    accion: 'otro',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ body }) =>
      `${Number(body.delta) < 0 ? 'Sacó' : 'Puso'} ${pesos(Math.abs(Number(body.delta)))}: ${texto(body.motivo)}`,
    datos: ({ body }) => ({ delta: body.delta, motivo: texto(body.motivo) }),
    claveUnica: ({ params, body }) => (body.claveDeAjuste ? `caja.ajuste:${params.id}:${texto(body.claveDeAjuste)}` : null),
  })
  async ajustarSaldoDeCuenta(@Param('id') id: string, @Body() dto: AjustarSaldoDto, @Req() req: ConUsuario) {
    const respuesta = await this.ajustarSaldo.execute({ cuentaId: id, ...dto, aCiegas: !req.user?.esAdmin });
    return this.sinSaldoDelCajon(req, respuesta, [{ campo: 'saldo', cuentaId: id }]);
  }

  @Post(':id/ajustes/:movimientoId/anulacion')
  @ApiOperation({ summary: 'Anula un "Poner o sacar plata" con un movimiento de reversa (no borra nada)' })
  @Auditar({
    que: 'caja.ajuste-anulado',
    accion: 'anular',
    entidad: 'cuenta',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) => texto(campo(respuesta, 'concepto')),
    datos: ({ params }) => ({ movimientoId: params.movimientoId }),
    claveUnica: ({ params }) => `caja.ajuste-anulado:${params.movimientoId}`,
  })
  async anularAjusteDeCuenta(@Param('id') id: string, @Param('movimientoId') movimientoId: string, @Req() req: ConUsuario) {
    const respuesta = await this.anularAjuste.execute({ cuentaId: id, movimientoId });
    return this.sinSaldoDelCajon(req, respuesta, [{ campo: 'saldo', cuentaId: id }]);
  }

  /**
   * LAS MONEDAS DEL REDONDEO, QUE LAS ANOTA EL CAJERO.
   *
   * El mostrador cobra el efectivo redondeado a $10 y la diferencia tiene que
   * quedar anotada en la caja, o el arqueo cierra con un descuadre de monedas
   * todos los días. Quien vende suele tener Ventas y no Caja, así que esa
   * anotación rebotaba con 403 y el POS se la comía en silencio: la venta
   * salía bien y el cajón quedaba mal.
   *
   * Es una ruta aparte de `:id/movimientos` y no el mismo endpoint con el
   * permiso aflojado: lo que el cajero necesita son cinco pesos, y el
   * movimiento genérico es cualquier cifra con cualquier concepto. El tope lo
   * hace cumplir el DTO (`RedondeoDeEfectivoDto`), y que sea en una caja y en
   * efectivo, el caso de uso.
   */
  @Post(':id/redondeos')
  @RequiereModulo('tesoreria', 'ventas')
  @ApiOperation({ summary: 'Anota la diferencia de monedas del redondeo en efectivo (a lo sumo $5, solo en una caja)' })
  async anotarRedondeo(@Param('id') id: string, @Body() dto: RedondeoDeEfectivoDto) {
    // UNO POR VENTA COBRADA EN EFECTIVO (auditoría del 12-11): el tope de $5
    // valía por llamada, y con una referencia inventada cada vez el cajero lo
    // repetía las veces que quisiera. Ahora la referencia es la de la venta
    // (`redondeo:{ventaId}`, la que manda el mostrador) y la venta tiene que
    // estar cobrada en efectivo; repetirla no anota otro.
    const ventaId = /^redondeo:(.+)$/.exec(dto.referenciaId)?.[1] ?? '';
    if (this.ventasEnEfectivo !== undefined && !(await this.ventasEnEfectivo.cobradaEnEfectivo(ventaId))) {
      throw new RedondeoSinVentaEnEfectivoException();
    }
    return this.anotarRedondeoDeEfectivo.execute({
      cuentaId: id,
      delta: dto.delta,
      concepto: dto.concepto,
      referenciaId: dto.referenciaId,
    });
  }
}

/** La request con el usuario que dejó el JwtGuard. */
type ConUsuario = { user?: { esAdmin: boolean; modulos: string[] } };

/**
 * ¿Puede mirar cuánta plata hay en las cuentas? El admin, Caja y Ventas sí;
 * el que entra a la lista solo por Gastos, no. Sin usuario no hay nada que
 * mostrar: el guard ya lo habría rechazado, así que acá se trata como el caso
 * más cerrado.
 */
function veLaPlata(usuario: { esAdmin: boolean; modulos: string[] } | undefined): boolean {
  if (usuario === undefined) return false;
  return usuario.esAdmin || usuario.modulos.includes('tesoreria') || usuario.modulos.includes('ventas');
}

/**
 * `desde` es un INSTANTE (la hora exacta en que se abrió el turno), no un día:
 * por eso no pasa por `fechaLocalDesde`. Uno que no se entiende es un 400 y no
 * un kardex vacío, para que el error se vea en vez de mostrar "sin movimientos".
 */
function instanteDesde(texto: string): Date {
  const instante = new Date(texto);
  if (Number.isNaN(instante.getTime())) {
    throw new BadRequestException(`"desde" no es una fecha válida: ${texto}`);
  }
  return instante;
}
