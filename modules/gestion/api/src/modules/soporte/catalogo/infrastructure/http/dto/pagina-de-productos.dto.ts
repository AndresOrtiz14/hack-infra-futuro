import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import {
  COLUMNAS_DE_LA_LISTA,
  FORMA_DE_LOS_RANGOS,
  type ColumnaDeLaLista,
} from '../../../domain/columnas-de-la-lista';
import {
  MAXIMO_POR_PAGINA,
  POR_PAGINA,
} from '../../../application/producto/listar-pagina-de-productos.use-case';

/** Lo que pide la pantalla Productos para dibujar una página (`GET /productos/pagina`). */
export class PaginaDeProductosDto {
  @ApiPropertyOptional({
    example: 1,
    description: 'Desde 1. Si es mayor que la última, se devuelve la última.',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @ApiPropertyOptional({
    example: POR_PAGINA,
    description: `Cuántos por página, hasta ${MAXIMO_POR_PAGINA}.`,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAXIMO_POR_PAGINA)
  porPagina?: number;

  @ApiPropertyOptional({
    example: 'fideos 400',
    description: 'Sin tildes y con las palabras en cualquier orden.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  buscar?: string;

  @ApiPropertyOptional({
    example: 'Lácteos',
    description: 'Escrita de cualquier forma. Vacía o ausente: todas.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(60)
  categoria?: string;

  @ApiPropertyOptional({ enum: ['activos', 'inactivos'], default: 'activos' })
  @IsOptional()
  @IsIn(['activos', 'inactivos'])
  estado?: 'activos' | 'inactivos';

  @ApiPropertyOptional({ enum: COLUMNAS_DE_LA_LISTA, description: 'La columna por la que se ordena. Ausente: por nombre.' })
  @IsOptional()
  @IsIn(COLUMNAS_DE_LA_LISTA)
  orden?: ColumnaDeLaLista;

  @ApiPropertyOptional({ enum: ['sube', 'baja'], default: 'sube' })
  @IsOptional()
  @IsIn(['sube', 'baja'])
  sentido?: 'sube' | 'baja';

  @ApiPropertyOptional({
    example: 'precio:1000:2000,margen::15',
    description: 'Columna, desde y hasta. Se filtra por precio, costo y margen.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(FORMA_DE_LOS_RANGOS)
  rangos?: string;
}
