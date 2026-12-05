import { Body, Controller, Patch, Post } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { CrearCodigoInvitacionUseCase } from '../../application/invitacion/crear-codigo-invitacion.use-case';
import { CanjearCodigoInvitacionUseCase } from '../../application/invitacion/canjear-codigo-invitacion.use-case';
import { DesactivarCodigoInvitacionUseCase } from '../../application/invitacion/desactivar-codigo-invitacion.use-case';
import { CrearCodigoInvitacionDto } from './dto/crear-codigo-invitacion.dto';
import { CanjearCodigoInvitacionDto } from './dto/canjear-codigo-invitacion.dto';
import { DesactivarCodigoInvitacionDto } from './dto/desactivar-codigo-invitacion.dto';
import { RequiereModulo } from '@modules/identidad/infrastructure/nest/guards/requiere-modulo.decorator';

/**
 * Códigos de invitación del onboarding. El controller solo traduce HTTP ↔ caso
 * de uso; el dominio valida activo/vigente/usos al canjear.
 */
@ApiTags('tenancy')
@RequiereModulo('config')
@Controller('invitaciones')
export class InvitacionController {
  constructor(
    private readonly crear: CrearCodigoInvitacionUseCase,
    private readonly canjear: CanjearCodigoInvitacionUseCase,
    private readonly desactivar: DesactivarCodigoInvitacionUseCase,
  ) {}

  @Post()
  @ApiOperation({ summary: 'Crea un código de invitación (usos máximos y vencimiento opcional)' })
  crearInvitacion(@Body() dto: CrearCodigoInvitacionDto) {
    return this.crear.execute({ ...dto });
  }

  @Post('canje')
  @ApiOperation({ summary: 'Canjea un código de invitación; devuelve los usos restantes' })
  canjearInvitacion(@Body() dto: CanjearCodigoInvitacionDto) {
    return this.canjear.execute({ codigo: dto.codigo });
  }

  @Patch('desactivacion')
  @ApiOperation({ summary: 'Desactiva un código de invitación' })
  desactivarInvitacion(@Body() dto: DesactivarCodigoInvitacionDto) {
    return this.desactivar.execute({ codigo: dto.codigo });
  }
}
