import { ApiProperty } from '@nestjs/swagger';
import { IsNumber, Min } from 'class-validator';

export class ActualizarStockMinimoDto {
  @ApiProperty({ example: 5, description: 'Nuevo stock mínimo para la alerta de reposición (decimales permitidos; 0 desactiva la alerta)' })
  @IsNumber()
  @Min(0)
  stockMinimo!: number;
}
