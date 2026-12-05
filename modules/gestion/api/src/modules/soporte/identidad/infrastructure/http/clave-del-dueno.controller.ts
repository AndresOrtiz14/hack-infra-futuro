import { Controller, Logger, Param, ParseUUIDPipe, Post, Req, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { PermitidoSinPlan } from '@shared/infrastructure/nest/permitido-sin-plan.decorator';
import { PlataformaGuard } from '@modules/tenancy/infrastructure/nest/guards/plataforma.guard';
import { ModuloLibre } from '../nest/guards/requiere-modulo.decorator';
import { BitacoraDeLaPlataforma } from '../nest/auditoria/bitacora-de-la-plataforma';
import { ReponerClaveDelDuenoUseCase } from '../../application/usuario/reponer-clave-del-dueno.use-case';

/**
 * "REPONER CLAVE" EN LA CONSOLA DE LA PLATAFORMA (29-11-2026, #147 de la lista).
 *
 * Es de la consola y cruza negocios, como `PlataformaController`, y por eso va
 * entero detrás de `PlataformaGuard`. Vive en identidad porque lo que toca es
 * la clave de una persona.
 *
 * La clave nueva viaja UNA vez, en esta respuesta: no se guarda en claro ni
 * se escribe en el log. Lo que queda es quién lo hizo y a qué negocio, en la
 * bitácora de ese negocio y en el log.
 */
@ApiTags('plataforma')
@ModuloLibre()
@PermitidoSinPlan()
@UseGuards(PlataformaGuard)
@Controller('plataforma/negocios')
export class ClaveDelDuenoController {
  private readonly logger = new Logger(ClaveDelDuenoController.name);

  constructor(
    private readonly reponer: ReponerClaveDelDuenoUseCase,
    private readonly bitacora: BitacoraDeLaPlataforma,
  ) {}

  @Post(':id/clave-del-dueno')
  @ApiOperation({ summary: 'Le pone al dueño del negocio una clave nueva al azar y la devuelve una sola vez' })
  async reponerClaveDelDueno(@Param('id', ParseUUIDPipe) id: string, @Req() req: { user: { usuarioId: string } }) {
    const salida = await TenantContext.run(id, () => this.reponer.execute({ negocioId: id }));
    await this.bitacora.anotar({
      negocioId: id,
      quienId: req.user.usuarioId,
      que: 'plataforma.clave-del-dueno',
      accion: 'editar',
      entidad: 'usuario',
      objetoId: salida.usuarioId,
      detalle: `Le puso una clave nueva al dueño (${salida.usuario}) desde la consola de HiGestio`,
    });
    this.logger.log(`Plataforma ${req.user.usuarioId} repuso la clave del dueño del negocio ${id}`);
    return { usuario: salida.usuario, nombre: salida.nombre, clave: salida.clave };
  }
}
