import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

export class DefinirCircuitoDespachoDto {
  @ApiProperty({
    enum: ['al_entregar', 'con_guia'],
    description:
      'al_entregar: la boleta sale al marcar la entrega. con_guia: sale una guía al cargar el ' +
      'camión y se factura después en la oficina',
  })
  @IsIn(['al_entregar', 'con_guia'])
  circuito!: 'al_entregar' | 'con_guia';
}

export class DefinirFormatoBalanzaDto {
  @ApiPropertyOptional({
    enum: ['peso', 'precio'],
    nullable: true,
    description:
      'Qué trae adentro la etiqueta de tu balanza. Sin esto (o null), las etiquetas se leen como ' +
      'códigos de barras comunes',
  })
  @IsOptional()
  @IsIn(['peso', 'precio', null])
  formato?: 'peso' | 'precio' | null;

  @ApiPropertyOptional({
    enum: [1, 2],
    description:
      'Cuántos dígitos fijos trae la etiqueta antes del código del producto. 2: "20 00012 00640 1", ' +
      'como sale de fábrica la mayoría de las balanzas. 1: "2 00012 00640 0 3". Sin esto queda el que estaba',
  })
  @IsOptional()
  @IsIn([1, 2])
  prefijo?: 1 | 2;
}

export class DefinirCajaConBancoDto {
  @ApiProperty({
    example: false,
    description: 'La caja con banco y tarjetas (true) o la simple (false)',
  })
  @IsBoolean()
  conBanco!: boolean;
}

export class DefinirCostoAutomaticoDto {
  @ApiProperty({
    example: true,
    description: 'Si cada compra recalcula sola el costo del producto por promedio ponderado',
  })
  @IsBoolean()
  activo!: boolean;
}

export class DefinirTopeDescuentoManualDto {
  @ApiPropertyOptional({
    example: 20,
    nullable: true,
    description: 'Hasta qué % de descuento a mano no se pide la clave de un administrador. null = sin tope',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  porcentaje?: number | null;
}

export class DefinirFinDelDiaDto {
  @ApiProperty({
    example: '05:00',
    description: "A qué hora termina el día del negocio, 'HH:MM' entre las 00:00 y las 12:00. '00:00' = a medianoche",
  })
  @IsString()
  @Matches(/^\d{2}:\d{2}$/)
  hora!: string;
}
