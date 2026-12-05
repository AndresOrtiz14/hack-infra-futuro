import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsOptional, IsString, ValidateNested } from 'class-validator';

/**
 * Una fila del archivo, TAL CUAL vino del Excel.
 *
 * Los números llegan como texto a propósito: un Excel chileno escribe "1.290" y
 * "1290,5", y si el DTO exigiera `number` la mitad de los archivos de verdad
 * fallarían antes de llegar al caso de uso, que sí sabe leerlos. Validar acá el
 * formato sería validarlo dos veces y en el lugar equivocado. Por lo mismo, el
 * "sí/no" de alcohol y la lista de códigos alternativos también viajan como
 * texto: el caso de uso los interpreta y, si no se entienden, falla ESA fila
 * con un motivo legible en vez de rechazar el archivo entero con un 400.
 */
export class FilaProductoDto {
  @ApiProperty({ example: 'Coca Cola 1.5L' })
  @IsString()
  nombre!: string;

  @ApiProperty({ example: '1.990' })
  @IsOptional()
  precio?: string | number;

  @ApiPropertyOptional({ example: '19', description: "'19' o '0'. Por defecto 19." })
  @IsOptional()
  @IsString()
  tasaIva?: string;

  @ApiPropertyOptional({ example: '7802345000012', description: 'Código de barras' })
  @IsOptional()
  @IsString()
  codigo?: string;

  @ApiPropertyOptional({ example: 'un' })
  @IsOptional()
  @IsString()
  unidad?: string;

  @ApiPropertyOptional({ example: '1.200' })
  @IsOptional()
  costo?: string | number;

  @ApiPropertyOptional({ example: '10' })
  @IsOptional()
  stockMinimo?: string | number;

  @ApiPropertyOptional({ example: 'Coca Cola', description: 'La marca, texto libre. Vacío = no se toca.' })
  @IsOptional()
  @IsString()
  marca?: string;

  @ApiPropertyOptional({ example: 'Cervezas', description: 'La categoría, texto libre. Vacío = no se toca.' })
  @IsOptional()
  @IsString()
  categoria?: string;

  @ApiPropertyOptional({
    example: 'sí',
    description: "'sí' o 'no' (también si, s, x, 1 / n, 0). Vacío = no se toca.",
  })
  @IsOptional()
  esAlcohol?: string | boolean;

  @ApiPropertyOptional({
    example: '7802345000029 | 7802345000036',
    description: 'Los otros códigos de barra del mismo producto, separados por | , ; o espacio. Se suman.',
  })
  @IsOptional()
  codigosAlternativos?: string | string[];

  @ApiPropertyOptional({
    example: '1.790',
    description: 'Precio del escalón mayorista. Va junto con mayoristaDesde.',
  })
  @IsOptional()
  precioMayorista?: string | number;

  @ApiPropertyOptional({ example: '6', description: 'Desde cuántas unidades se cobra el precio mayorista.' })
  @IsOptional()
  mayoristaDesde?: string | number;

  @ApiPropertyOptional({
    example: '24',
    description:
      'Cuántos hay en el local activo. Solo abre la ficha de los productos que la fila crea; a uno que ya estaba no se le toca el stock.',
  })
  @IsOptional()
  stockInicial?: string | number;

  @ApiPropertyOptional({
    example: 'Licores y destilados',
    description:
      "Impuesto a las bebidas: el código del SII ('24', '25', '26', '27', '271') o en palabras " +
      "(licores, vinos, cervezas, bebidas, bebidas con mucha azúcar, no paga). Vacío = no se toca.",
  })
  @IsOptional()
  codigoIla?: string | number;

  @ApiPropertyOptional({
    example: 'CR-470',
    description: 'El código propio del negocio, aparte del de barras. Vacío = no se toca.',
  })
  @IsOptional()
  sku?: string | number;
}

export class ImportarProductosDto {
  @ApiProperty({ type: [FilaProductoDto] })
  @IsArray()
  // Un tope alto pero real: un archivo de más de 2.000 filas es un catálogo
  // entero de supermercado, y conviene partirlo antes que dejar la petición
  // colgada varios minutos.
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => FilaProductoDto)
  filas!: FilaProductoDto[];
}
