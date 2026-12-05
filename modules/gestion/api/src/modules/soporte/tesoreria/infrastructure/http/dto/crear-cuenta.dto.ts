import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, Min, MinLength } from 'class-validator';

export class CrearCuentaDto {
  @ApiProperty({ example: 'Caja principal' })
  @IsString()
  @MinLength(1)
  nombre!: string;

  @ApiProperty({
    enum: ['caja', 'banco', 'billetera_digital'],
    example: 'caja',
    description: "Tipo de cuenta: 'caja', 'banco' o 'billetera_digital'",
  })
  @IsIn(['caja', 'banco', 'billetera_digital'])
  tipo!: string;

  @ApiPropertyOptional({ example: 0, description: 'Saldo inicial en CLP (entero). Por defecto $0' })
  @IsOptional()
  @IsInt()
  @Min(0)
  saldoInicial?: number;
}
