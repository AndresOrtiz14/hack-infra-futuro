import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDate, IsOptional, IsString, MinLength, ValidateNested } from 'class-validator';
import { ItemRemitoDto } from './item-remito.dto';

export class CrearRemitoBorradorDto {
  @ApiProperty({
    example: 'c0ffee00-0000-0000-0000-000000000000',
    description: 'Cliente al que se le despacha la mercadería',
  })
  @IsString()
  @MinLength(1)
  clienteId!: string;

  @ApiProperty({ example: '2026-07-10T00:00:00.000Z', description: 'Fecha del remito' })
  @Type(() => Date)
  @IsDate()
  fecha!: Date;

  @ApiPropertyOptional({ type: [ItemRemitoDto], description: 'Ítems iniciales del borrador' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ItemRemitoDto)
  items?: ItemRemitoDto[];
}
