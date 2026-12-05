import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class LevantarPlataDto {
  @ApiProperty({ description: 'A qué cuenta del negocio va la plata (banco, caja fuerte, otra caja)' })
  @IsString()
  destinoId!: string;

  @ApiProperty({ example: 300000, description: 'Cuánto se levanta, CLP' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiPropertyOptional({ example: 'Depósito del mediodía' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  motivo?: string;

  @ApiPropertyOptional({ description: 'Dos llamadas con la misma clave son UNA sola levantada' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveDeLevantada?: string;
}
