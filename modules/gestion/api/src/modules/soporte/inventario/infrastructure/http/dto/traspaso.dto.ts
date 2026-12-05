import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class LineaDelTraspasoDto {
  @ApiProperty({ example: '5f0c2c6e-9c1a-4f10-8db3-2f4c9a5b7e21' })
  @IsUUID()
  productoId!: string;

  @ApiProperty({ example: 12, description: 'Cuánto se manda; admite decimales (kilos)' })
  @IsNumber()
  @Min(0.001)
  cantidad!: number;
}

/** Arma un traspaso en borrador. */
export class CrearTraspasoDto {
  @ApiPropertyOptional({
    description:
      'De qué local sale. Solo lo mira el administrador; a los demás les sale de su local. ' +
      'En "Todos los locales" el administrador tiene que decirlo',
  })
  @IsOptional()
  @IsUUID()
  origenId?: string;

  @ApiProperty({ description: 'A qué local va' })
  @IsUUID()
  destinoId!: string;

  @ApiProperty({ type: [LineaDelTraspasoDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => LineaDelTraspasoDto)
  lineas!: LineaDelTraspasoDto[];

  @ApiPropertyOptional({ description: 'Lo que quieras que diga el papel (quién lo lleva, en qué caja va)' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  nota?: string;

  @ApiPropertyOptional({ description: 'La pantalla la genera al abrir el formulario: el doble toque no arma dos' })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  claveIdempotencia?: string;
}

export class LineaRecibidaDto {
  @ApiProperty({ example: 1 })
  @IsInt()
  @Min(1)
  numeroLinea!: number;

  @ApiProperty({ example: 10, description: 'Cuánto llegó de verdad, de 0 a lo enviado' })
  @IsNumber()
  @Min(0)
  recibida!: number;
}

/** Lo que llegó. Las líneas que no vienen llegaron completas. */
export class RecibirTraspasoDto {
  @ApiPropertyOptional({ type: [LineaRecibidaDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(300)
  @ValidateNested({ each: true })
  @Type(() => LineaRecibidaDto)
  lineas?: LineaRecibidaDto[];
}

/** Anular: la clave de un administrador, que se pide solo si el traspaso ya salió. */
export class AnularTraspasoDto {
  @ApiPropertyOptional({ description: 'La clave de un administrador. Hace falta si el traspaso ya salió' })
  @IsOptional()
  @IsString()
  @MaxLength(200)
  claveAdmin?: string;
}
