import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ValidateNested } from 'class-validator';
import { ItemRemitoDto } from './item-remito.dto';

export class AgregarItemRemitoDto {
  @ApiProperty({ type: ItemRemitoDto, description: 'Ítem a agregar al remito en borrador' })
  @ValidateNested()
  @Type(() => ItemRemitoDto)
  item!: ItemRemitoDto;
}
