import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MinLength } from 'class-validator';

export class ActualizarDatosFiscalesClienteDto {
  @ApiPropertyOptional({ example: 'Comercializadora Ltda' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  razonSocial?: string | null;

  @ApiPropertyOptional({ example: 'Venta al por mayor' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  giro?: string | null;

  @ApiPropertyOptional({ example: 'Av. Las Condes 1234' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  direccion?: string | null;

  @ApiPropertyOptional({ example: 'Las Condes' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  comuna?: string | null;

  @ApiPropertyOptional({ example: 'Santiago' })
  @IsOptional()
  @IsString()
  @MinLength(1)
  ciudad?: string | null;
}
