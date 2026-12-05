import { ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsOptional, IsUUID } from 'class-validator';

export class EmitirVentasSinBoletaDto {
  @ApiPropertyOptional({
    type: [String],
    description: 'Las ventas a emitir. Sin esto, todas las que quedaron sin boleta.',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  ventaIds?: string[];
}
