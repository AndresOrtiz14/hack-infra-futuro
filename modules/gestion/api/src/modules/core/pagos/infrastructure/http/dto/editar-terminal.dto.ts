import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';

export class EditarTerminalDto {
  @ApiPropertyOptional({ example: 'Caja 2' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  nombre?: string;

  @ApiPropertyOptional({ description: 'Mover la máquina a otro local (y su plata a la cuenta de ese local)' })
  @IsOptional()
  @IsUUID()
  sucursalId?: string;

  @ApiPropertyOptional({ description: 'false la apaga; true la vuelve a prender' })
  @IsOptional()
  @IsBoolean()
  activa?: boolean;
}
