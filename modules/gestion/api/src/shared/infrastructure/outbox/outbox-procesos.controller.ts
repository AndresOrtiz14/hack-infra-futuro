import { Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { AdminGuard } from '@modules/identidad/infrastructure/nest/guards/admin.guard';
import { ModuloLibre } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';
import {
  ListarEventosFracasadosUseCase,
  ReencolarEventoFracasadoUseCase,
} from './bandeja-de-fracasados.use-cases';

/**
 * La bandeja de detenidos del buzón, para el admin del negocio. Es la otra
 * mitad de "el buzón se rinde y avisa": la campana dice QUE algo fracasó; acá
 * se ve QUÉ era, por qué, y se lo devuelve al lote una vez corregida la causa.
 *
 * Muestra las dos formas de estar detenido: la fila que fracasó sola y la que
 * una persona retuvo para que dejara de sonar. Cada una trae su `estado`.
 *
 * Solo admin (mismo criterio que reabrir una caja o tocar usuarios): reencolar
 * un evento re-ejecuta reacciones de negocio, no es una consulta.
 *
 * SIN MÓDULO, Y DICHO (13-11-2026). El buzón no es de ningún módulo del
 * catálogo: es de la plataforma. Sin `@ModuloLibre()` el `ModuloGuard`, que
 * niega toda ruta que no declara nada, le contestaba 403 también al dueño, y
 * los eventos detenidos no los podía ver ni reintentar nadie.
 */
@ApiTags('outbox')
@ModuloLibre()
@UseGuards(AdminGuard)
@Controller('outbox')
export class OutboxProcesosController {
  constructor(
    private readonly listar: ListarEventosFracasadosUseCase,
    private readonly reencolar: ReencolarEventoFracasadoUseCase,
  ) {}

  @Get('fracasados')
  @ApiOperation({
    summary: 'Los eventos detenidos (los que el buzón dio por perdidos y los retenidos a mano), con su último error',
  })
  async fracasados() {
    return this.listar.execute();
  }

  @Post('fracasados/:id/reencolar')
  @ApiOperation({ summary: 'Devuelve un evento detenido al lote de pendientes (corrige la causa primero)' })
  async reencolarFracasado(@Param('id', ParseUUIDPipe) id: string) {
    const reencolado = await this.reencolar.execute(id);
    if (!reencolado) {
      // O el id no existe, o no es de este negocio, o alguien lo reencoló
      // primero. Para el que aprieta el botón las tres son la misma noticia.
      throw new NotFoundException('No hay ningún evento detenido con ese id en este negocio');
    }
    return { reencolado: true };
  }
}
