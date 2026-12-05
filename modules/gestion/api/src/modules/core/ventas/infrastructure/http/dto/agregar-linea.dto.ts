import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ValidateNested } from 'class-validator';
import { LineaVentaDto } from './linea-venta.dto';

/** Agrega un renglón a un documento en borrador (RN-06). */
export class AgregarLineaDto {
  @ApiProperty({ type: LineaVentaDto, description: 'Renglón a agregar' })
  @ValidateNested()
  @Type(() => LineaVentaDto)
  linea!: LineaVentaDto;
}
