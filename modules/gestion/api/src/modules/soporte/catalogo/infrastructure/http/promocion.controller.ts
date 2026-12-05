import { Body, Controller, Delete, Get, HttpCode, Optional, Param, Patch, Post, UseGuards } from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { tope } from '@shared/infrastructure/nest/topes-de-intentos';
import { Auditar } from '@modules/identidad/infrastructure/nest/auditoria/auditar.decorator';
import { campo, texto } from '@modules/identidad/infrastructure/nest/auditoria/textos';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import {
  AlcanceDelNegocioPort,
  elNegocioUsaElModulo,
} from '@modules/identidad/application/ports/alcance-del-negocio.port';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import {
  BorrarPromocionUseCase,
  CambiarEstadoPromocionUseCase,
  CrearPromocionUseCase,
  ListarPromocionesUseCase,
} from '../../application/promocion/promocion.use-cases';
import { CambiarEstadoPromocionDto, CrearPromocionDto } from './dto/promocion.dto';

/** Mismo tope que las otras claves de administrador (la caja, el cobro). */
const CLAVES_DE_ADMIN_POR_MINUTO = tope(10);

/** "rebaja 100%", o nada si no se supo. */
function rebajaEnTexto(respuesta: unknown): string {
  const rebaja = campo(respuesta, 'rebaja');
  return typeof rebaja === 'number' ? `, que rebaja ${rebaja}%` : '';
}

/**
 * "Llevando 3, $1.000".
 *
 * La promo se define UNA vez acá y el punto de venta la aplica solo. Nadie
 * tipea descuentos a mano con el cliente esperando.
 */
@ApiTags('promociones')
@RequiereModulo('promociones')
@Controller('promociones')
export class PromocionController {
  constructor(
    private readonly crear: CrearPromocionUseCase,
    private readonly listarTodas: ListarPromocionesUseCase,
    private readonly cambiarEstado: CambiarEstadoPromocionUseCase,
    private readonly borrar: BorrarPromocionUseCase,
    /** El plan y los módulos del negocio (ver `vigentes`). */
    @Optional() private readonly alcance?: AlcanceDelNegocioPort,
  ) {}

  @Get()
  @ApiOperation({ summary: 'Las promociones cargadas, con cuáles están corriendo hoy' })
  listar() {
    return this.listarTodas.execute();
  }

  /**
   * LAS VIGENTES, PARA VENDER. El servidor aplica las promociones al emitir, así
   * que el mostrador tiene que verlas para cobrar lo mismo que dice la boleta:
   * sin esto, el cajero sin el permiso de Promociones cobraba el precio lleno y
   * la boleta salía con descuento. Leer las vigentes no le deja crearlas ni
   * apagarlas: eso sigue siendo de Promociones.
   */
  @Get('vigentes')
  @RequiereModulo('promociones', 'ventas')
  @ApiOperation({ summary: 'Las promociones que corren hoy, para el punto de venta' })
  async vigentes() {
    // Entra también con Ventas, así que acá se mira lo que el candado no:
    // con Promociones fuera del plan o apagado, el mostrador no muestra
    // ninguna, igual que el servidor no cobra ninguna (24-10-2026).
    if (this.alcance !== undefined) {
      const alcance = await this.alcance.alcanceDe(TenantContext.currentTenantId());
      if (!elNegocioUsaElModulo(alcance, 'promociones')) return [];
    }
    return this.listarTodas.vigentes();
  }

  /**
   * Una promo que rebaja más de la mitad pide la clave de un administrador y
   * queda en la bitácora (#29 de la lista del 29-11). Las demás, como siempre.
   */
  @Post()
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_ADMIN_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Carga una promoción. Sobre la mitad de rebaja pide la clave de un admin' })
  @Auditar({
    que: 'promocion.con-clave',
    accion: 'otro',
    entidad: 'promocion',
    objetoId: ({ respuesta }) => texto(campo(respuesta, 'id')),
    detalle: ({ body, respuesta }) =>
      `Cargó la promoción "${texto(body.nombre)}"${rebajaEnTexto(respuesta)} (clave de administrador)`,
    datos: ({ body, respuesta }) => ({ nombre: texto(body.nombre), tipo: texto(body.tipo), rebaja: campo(respuesta, 'rebaja') }),
    si: ({ respuesta }) => campo(respuesta, 'conClave') === true,
  })
  crearPromocion(@Body() dto: CrearPromocionDto) {
    return this.crear.execute(dto);
  }

  /** Se apaga y se prende: la del 18 vuelve el año que viene. Prender una de más de la mitad pide la clave. */
  @Patch(':id/estado')
  @UseGuards(ThrottlerGuard)
  @Throttle({ default: { limit: CLAVES_DE_ADMIN_POR_MINUTO, ttl: 60_000 } })
  @ApiOperation({ summary: 'Prende o apaga una promoción sin borrarla' })
  @Auditar({
    que: 'promocion.prendida-con-clave',
    accion: 'otro',
    entidad: 'promocion',
    objetoId: ({ params }) => params.id,
    detalle: ({ respuesta }) =>
      `Prendió la promoción "${texto(campo(respuesta, 'nombre'))}"${rebajaEnTexto(respuesta)} (clave de administrador)`,
    datos: ({ respuesta }) => ({ nombre: texto(campo(respuesta, 'nombre')), rebaja: campo(respuesta, 'rebaja') }),
    si: ({ respuesta }) => campo(respuesta, 'conClave') === true,
  })
  cambiar(@Param('id') id: string, @Body() dto: CambiarEstadoPromocionDto) {
    return this.cambiarEstado.execute({ id, activa: dto.activa, clave: dto.clave });
  }

  /** La que se cargó mal no vuelve: apagarla solo la deja estorbando en la lista. */
  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({ summary: 'Borra una promoción cargada mal' })
  borrarPromocion(@Param('id') id: string) {
    return this.borrar.execute({ id });
  }
}
