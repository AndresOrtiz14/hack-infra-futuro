import { ApiProperty } from '@nestjs/swagger';
import { IsInt, IsString, Min, MinLength } from 'class-validator';

/** RN-11: fija (crea o actualiza) el precio especial de un producto para un cliente. */
export class FijarPrecioClienteDto {
  @ApiProperty({ example: 'a1b2c3d4-0000-0000-0000-000000000000', description: 'Id del producto' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({ example: 'b2c3d4e5-0000-0000-0000-000000000000', description: 'Id del cliente' })
  @IsString()
  @MinLength(1)
  clienteId!: string;

  @ApiProperty({ example: 2200, description: 'Precio especial en CLP (entero), mayor que $0' })
  @IsInt()
  @Min(0)
  precio!: number;
}
