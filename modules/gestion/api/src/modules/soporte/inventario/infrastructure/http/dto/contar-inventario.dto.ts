import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsDateString,
  IsNumber,
  IsOptional,
  IsString,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';

export class LineaDelConteoDto {
  @ApiProperty({ example: '5f0c2c6e-9c1a-4f10-8db3-2f4c9a5b7e21' })
  @IsString()
  @MinLength(1)
  productoId!: string;

  @ApiProperty({ example: 12, description: 'Lo contado en el estante; admite decimales (kilos). 0 = no queda' })
  @IsNumber()
  @Min(0)
  contado!: number;

  @ApiPropertyOptional({
    example: '2026-10-19T09:05:00-03:00',
    description: 'Cuándo se contó este producto. Sin esto vale la hora de la toma',
  })
  @IsOptional()
  @IsDateString()
  momento?: string;
}

/** Una toma de inventario: lo contado en el local activo, con la hora en que se contó. */
export class ContarInventarioDto {
  @ApiProperty({
    example: '2026-10-19T09:00:00-03:00',
    description:
      'Cuándo se contó. La diferencia se calcula contra lo que el sistema tenía a esa hora, así ' +
      'que lo vendido entre contar y guardar se respeta',
  })
  @IsDateString()
  momento!: string;

  @ApiProperty({
    example: '5f0c2c6e-9c1a-4f10-8db3-2f4c9a5b7e21',
    description:
      'Identidad de ESTA toma: la pantalla la genera al empezar a contar y la repite en cada envío. ' +
      'Reenviar el mismo conteo no corrige dos veces',
  })
  @IsString()
  @MinLength(8)
  @MaxLength(64)
  claveIdempotencia!: string;

  @ApiPropertyOptional({
    example: '2026-10-19T09:31:12-03:00',
    description:
      'La hora que marca el aparato al mandar. Con ella el servidor pasa las horas del conteo a su ' +
      'propio reloj: con el PC del mostrador atrasado, lo vendido justo antes de contar no se ' +
      'descuenta dos veces. Sin ella las horas valen tal cual',
  })
  @IsOptional()
  @IsDateString()
  relojDelAparato?: string;

  @ApiProperty({ type: [LineaDelConteoDto] })
  @IsArray()
  @ArrayNotEmpty()
  // La pantalla manda de a 200: el tope es para que un archivo raro no deje
  // corriendo una sola petición durante minutos.
  @ArrayMaxSize(1000)
  @ValidateNested({ each: true })
  @Type(() => LineaDelConteoDto)
  lineas!: LineaDelConteoDto[];
}
