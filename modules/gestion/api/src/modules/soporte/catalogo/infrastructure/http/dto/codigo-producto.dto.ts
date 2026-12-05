import { ApiProperty } from '@nestjs/swagger';
import { IsString, MinLength } from 'class-validator';

export class CodigoProductoDto {
  @ApiProperty({
    example: '7801234567890',
    description: 'Otro código de barras que encuentra este mismo producto',
  })
  @IsString()
  @MinLength(1)
  codigo!: string;
}
