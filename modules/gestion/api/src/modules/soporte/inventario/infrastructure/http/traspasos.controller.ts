import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Query, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiQuery, ApiTags } from '@nestjs/swagger';
import { SucursalContext } from '@shared/infrastructure/sucursal-context';
import { ModuloDelNegocio, RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { QuienLoHace } from '../../domain/entities/traspaso.entity';
import { CrearTraspasoUseCase } from '../../application/traspasos/crear-traspaso.use-case';
import { EnviarTraspasoUseCase } from '../../application/traspasos/enviar-traspaso.use-case';
import { RecibirTraspasoUseCase } from '../../application/traspasos/recibir-traspaso.use-case';
import { AnularTraspasoUseCase } from '../../application/traspasos/anular-traspaso.use-case';
import { EnviarYRecibirTraspasoUseCase } from '../../application/traspasos/enviar-y-recibir-traspaso.use-case';
import { ResultadoDelTraspaso } from '../../application/traspasos/mover-traspaso';
import { FiltroDeTraspasos, TraspasoLeido, TraspasosQuery } from '../persistence/typeorm/traspasos.query';
import { TraspasoNoEncontradoException } from '../../inventario.exceptions';
import { AnularTraspasoDto, CrearTraspasoDto, RecibirTraspasoDto } from './dto/traspaso.dto';
import { LocalesDelTraspasoPort } from '../../application/ports/locales-del-traspaso.port';

type ConUsuario = { user?: { usuarioId?: string; esAdmin?: boolean } };

/** Lo que contestan las acciones: qué pasó, y el traspaso como queda. */
export interface RespuestaDelTraspaso {
  resultado: 'hecho' | 'ya-estaba';
  traspaso: TraspasoLeido | null;
}

/**
 * TRASPASO ENTRE LOCALES (punto 4b). Ver `Traspaso` para el recorrido.
 *
 * Lo abre el módulo `traspasos` o el de Stock: envía cualquiera del origen y
 * recibe cualquiera del destino (decisión del 18-10), y el que recibe la
 * mercadería en un local suele tener Stock y no necesariamente este módulo.
 * Quién puede qué lo decide el agregado con el local DE LA SESIÓN, que para
 * quien no es administrador lo fija el servidor.
 *
 * Con Traspasos apagado no se EMPIEZA un traspaso, aunque se llegue con Stock
 * (#156): crear, enviar y enviar-y-recibir llevan `@ModuloDelNegocio`. Recibir,
 * anular y las lecturas siguen abiertas con los permisos de siempre, para
 * terminar lo que ya va en camino: la mercadería salió del origen y, si se
 * cortara todo, no podría entrar al destino (hallazgo 2.1 del ciclo del 01-12).
 *
 * La bitácora no se anota acá con `@Auditar`: la escriben los eventos
 * (`traspaso.enviado`, `.recibido`, `.anulado`, `.con-faltante`).
 */
@ApiTags('inventario')
@RequiereModulo('traspasos', 'inventario')
@Controller('traspasos')
export class TraspasosController {
  constructor(
    private readonly lectura: TraspasosQuery,
    private readonly crearTraspaso: CrearTraspasoUseCase,
    private readonly enviarTraspaso: EnviarTraspasoUseCase,
    private readonly recibirTraspaso: RecibirTraspasoUseCase,
    private readonly anularTraspaso: AnularTraspasoUseCase,
    private readonly enviarYRecibirTraspaso: EnviarYRecibirTraspasoUseCase,
    private readonly locales: LocalesDelTraspasoPort,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Los traspasos que salen o llegan a este local (todos, en "Todos los locales")' })
  @ApiQuery({ name: 'ver', required: false, enum: ['abiertos', 'por-recibir', 'todos'] })
  listar(@Query('ver') ver?: string): Promise<TraspasoLeido[]> {
    const filtro: FiltroDeTraspasos = ver === 'por-recibir' || ver === 'todos' ? ver : 'abiertos';
    return this.lectura.listar(filtro);
  }

  /**
   * LOS LOCALES ABIERTOS DEL NEGOCIO, para elegir a dónde mandar.
   *
   * Quien no es administrador solo tiene su local en `GET /sucursales/activa`
   * (no puede moverse de él), y con eso la pantalla creía que el negocio tenía
   * un solo local: no le ofrecía traspasos ni tenía a dónde mandar. Mandar a
   * otro local no es moverse a él, así que acá ve todos.
   */
  @Get('locales')
  @ApiOperation({ summary: 'Los locales abiertos del negocio, para elegir a dónde mandar' })
  async localesAbiertos(): Promise<Array<{ id: string; nombre: string | null; direccion: string | null }>> {
    return (await this.locales.abiertos()).map((l) => ({ id: l.sucursalId, nombre: l.nombre, direccion: l.direccion }));
  }

  /** El número del menú. Va antes de `:id` por el orden de resolución de Nest. */
  @Get('por-recibir/cuantos')
  @ApiOperation({ summary: 'Cuántos traspasos esperan que alguien de este local los reciba' })
  async cuantosPorRecibir(): Promise<{ cantidad: number }> {
    return { cantidad: await this.lectura.cuantosPorRecibir() };
  }

  @Get('en-camino')
  @ApiOperation({ summary: 'Lo que salió de un local y todavía no entra a otro, por producto' })
  enCamino() {
    return this.lectura.enCamino();
  }

  @Get(':id')
  @ApiOperation({ summary: 'Un traspaso, con sus líneas (es lo que imprime la guía interna)' })
  async porId(@Param('id', ParseUUIDPipe) id: string): Promise<TraspasoLeido> {
    const leido = await this.lectura.porId(id);
    if (leido === null) throw new TraspasoNoEncontradoException();
    return leido;
  }

  @Post()
  @ModuloDelNegocio('traspasos')
  @ApiOperation({ summary: 'Arma un traspaso en borrador (no mueve stock todavía)' })
  async crear(@Body() dto: CrearTraspasoDto, @Req() req: ConUsuario): Promise<RespuestaDelTraspaso> {
    const { traspaso, yaExistia } = await this.crearTraspaso.execute(
      {
        origenId: dto.origenId ?? null,
        destinoId: dto.destinoId,
        lineas: dto.lineas,
        nota: dto.nota ?? null,
        clave: dto.claveIdempotencia ?? null,
      },
      quien(req),
      new Date(),
    );
    return { resultado: yaExistia ? 'ya-estaba' : 'hecho', traspaso: await this.lectura.porId(traspaso.id.toString()) };
  }

  @Post(':id/enviar')
  @ModuloDelNegocio('traspasos')
  @ApiOperation({ summary: 'La mercadería sale del origen y queda en camino' })
  enviar(@Param('id', ParseUUIDPipe) id: string, @Req() req: ConUsuario): Promise<RespuestaDelTraspaso> {
    return this.responder(this.enviarTraspaso.execute(id, quien(req), new Date()));
  }

  @Post(':id/recibir')
  @ApiOperation({ summary: 'Llegó al destino: entra lo enviado y lo que faltó queda como merma' })
  recibir(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RecibirTraspasoDto,
    @Req() req: ConUsuario,
  ): Promise<RespuestaDelTraspaso> {
    return this.responder(this.recibirTraspaso.execute(id, dto.lineas ?? [], quien(req), new Date()));
  }

  @Post(':id/enviar-y-recibir')
  @ModuloDelNegocio('traspasos')
  @UseGuards(AdminGuard)
  @ApiOperation({ summary: 'Solo administrador: sale del origen y entra completo al destino, de una' })
  enviarYRecibir(@Param('id', ParseUUIDPipe) id: string, @Req() req: ConUsuario): Promise<RespuestaDelTraspaso> {
    return this.responder(this.enviarYRecibirTraspaso.execute(id, quien(req), new Date()));
  }

  @Post(':id/anular')
  @ApiOperation({
    summary: 'Anula un traspaso que no se ha recibido; si ya salió, vuelve al origen y pide la clave de un administrador',
  })
  anular(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: AnularTraspasoDto,
    @Req() req: ConUsuario,
  ): Promise<RespuestaDelTraspaso> {
    return this.responder(this.anularTraspaso.execute(id, quien(req), new Date(), dto?.claveAdmin ?? null));
  }

  private async responder(accion: Promise<ResultadoDelTraspaso>): Promise<RespuestaDelTraspaso> {
    const { resultado, traspaso } = await accion;
    return { resultado, traspaso: await this.lectura.porId(traspaso.id.toString()) };
  }
}

/** Quién pide y dónde está parado (para quien no es admin, su local fijo). */
function quien(req: ConUsuario): QuienLoHace {
  return {
    usuarioId: req.user?.usuarioId ?? null,
    esAdmin: req.user?.esAdmin === true,
    localActivo: SucursalContext.filtro(),
  };
}
