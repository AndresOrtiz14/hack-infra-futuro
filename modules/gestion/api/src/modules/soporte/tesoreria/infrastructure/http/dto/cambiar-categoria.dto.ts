import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString } from 'class-validator';

export class CambiarCategoriaDto {
  @ApiPropertyOptional({ description: 'Id de la categoría, o null/ausente para quitarla' })
  @IsOptional()
  @IsString()
  categoriaId?: string | null;
}
