import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsInt, Min, ValidateNested } from 'class-validator';

export class EscalonDePrecioDto {
  @ApiProperty({ example: 10, description: 'Desde cuántas unidades aplica (2 o más)' })
  @IsInt()
  @Min(2)
  desde!: number;

  @ApiProperty({ example: 1050, description: 'Precio por unidad a partir de esa cantidad' })
  @IsInt()
  @Min(1)
  precio!: number;
}

/** La lista completa: lo que se manda REEMPLAZA lo que había. Vacía la borra. */
export class DefinirEscalonesPrecioDto {
  @ApiProperty({ type: [EscalonDePrecioDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EscalonDePrecioDto)
  escalones!: EscalonDePrecioDto[];
}
