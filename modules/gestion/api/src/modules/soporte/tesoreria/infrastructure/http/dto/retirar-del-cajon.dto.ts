import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

/** Sacar plata del cajón con motivo (C5-RF1). Sin clave de supervisor: rutina de mostrador. */
export class RetirarDelCajonDto {
  @ApiProperty({ example: 5000, description: 'Cuánto sale, CLP entero > 0' })
  @IsInt()
  @Min(1)
  monto!: number;

  @ApiProperty({ example: 'pan', description: 'Para qué salió. Obligatorio: sin motivo no hay rastro.' })
  @IsString()
  @MaxLength(150)
  motivo!: string;

  @ApiPropertyOptional({ description: 'Dos llamadas con la misma clave son UN solo retiro' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveDeRetiro?: string;
}
