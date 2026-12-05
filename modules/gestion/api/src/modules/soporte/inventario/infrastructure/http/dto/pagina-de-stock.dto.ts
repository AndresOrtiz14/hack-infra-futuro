import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { FORMA_DE_LOS_RANGOS } from '@modules/catalogo/domain/columnas-de-la-lista';
import {
  COLUMNAS_DE_STOCK,
  MAXIMO_POR_PAGINA_DE_STOCK,
  POR_PAGINA_DE_STOCK,
  type ColumnaDeStock,
  type VistaDeStock,
} from '../../persistence/typeorm/pagina-de-stock.query';

/** Lo que pide la pantalla Stock para dibujar una página (`GET /inventario/stock/pagina`). */
export class PaginaDeStockDto {
  @ApiPropertyOptional({ example: 1, description: 'Desde 1. Si es mayor que la última, se devuelve la última.' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  pagina?: number;

  @ApiPropertyOptional({
    example: POR_PAGINA_DE_STOCK,
    description: `Cuántas fichas por página, hasta ${MAXIMO_POR_PAGINA_DE_STOCK}.`,
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAXIMO_POR_PAGINA_DE_STOCK)
  porPagina?: number;

  @ApiPropertyOptional({ example: 'cerveza lata', description: 'Sin tildes y con las palabras en cualquier orden.' })
  @IsOptional()
  @IsString()
  @MaxLength(120)
  buscar?: string;

  @ApiPropertyOptional({ enum: ['todas', 'bajo', 'negativo'], default: 'todas' })
  @IsOptional()
  @IsIn(['todas', 'bajo', 'negativo'])
  vista?: VistaDeStock;

  @ApiPropertyOptional({
    enum: COLUMNAS_DE_STOCK,
    description: 'La columna por la que se ordena. Ausente: primero el faltante y lo que hay que reponer.',
  })
  @IsOptional()
  @IsIn(COLUMNAS_DE_STOCK)
  orden?: ColumnaDeStock;

  @ApiPropertyOptional({ enum: ['sube', 'baja'], default: 'sube' })
  @IsOptional()
  @IsIn(['sube', 'baja'])
  sentido?: 'sube' | 'baja';

  @ApiPropertyOptional({
    example: 'stock:0:10',
    description: 'Columna, desde y hasta. Se filtra por stock, minimo y plata.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  @Matches(FORMA_DE_LOS_RANGOS)
  rangos?: string;
}
