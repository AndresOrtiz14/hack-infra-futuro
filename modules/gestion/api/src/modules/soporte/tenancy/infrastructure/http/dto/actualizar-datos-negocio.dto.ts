import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsIn, IsString, Matches, MaxLength, ValidateIf } from 'class-validator';
import { LOGO_MAX_CARACTERES } from '../../../application/configuracion/actualizar-datos-negocio.use-case';

/**
 * Los datos del local que van en el ticket. Todo opcional: lo que no viene, no
 * se toca; vacío o `null` borra ese dato.
 *
 * Usa `ValidateIf` y no `IsOptional` porque `IsOptional` se saltea la
 * validación cuando el valor es null, y acá null significa algo distinto de
 * "no vino": significa "sácalo".
 */
export class ActualizarDatosNegocioDto {
  @ApiPropertyOptional({ example: 'Almacén Doña Rosa', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(120)
  nombreFantasia?: string | null;

  @ApiPropertyOptional({ example: 'Av. Alemania 1234, Concepción', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(200)
  direccion?: string | null;

  @ApiPropertyOptional({ example: '+56 41 234 5678', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(40)
  telefono?: string | null;

  @ApiPropertyOptional({ example: 'Gracias por tu compra', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(200)
  mensajePie?: string | null;

  @ApiPropertyOptional({ example: '76.123.456-0', nullable: true, description: 'RUT del negocio' })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(20)
  rut?: string | null;

  @ApiPropertyOptional({
    enum: ['persona', 'empresa'],
    nullable: true,
    description: 'Con qué RUT factura: el de la persona o el de la empresa',
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsIn(['persona', 'empresa'])
  tipoContribuyente?: 'persona' | 'empresa' | null;

  @ApiPropertyOptional({ example: 'Comercial Los Andes SpA', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(160)
  razonSocial?: string | null;

  @ApiPropertyOptional({ example: 'Venta al por menor de alimentos', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  @MaxLength(160)
  giro?: string | null;

  @ApiPropertyOptional({ example: 'contacto@minegocio.cl', nullable: true })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined && valor !== '')
  @IsEmail({}, { message: 'El correo no parece válido' })
  @MaxLength(160)
  email?: string | null;

  @ApiPropertyOptional({
    description: 'Logo como data URI de imagen. null lo saca.',
    nullable: true,
  })
  @ValidateIf((_, valor) => valor !== null && valor !== undefined)
  @IsString()
  // Solo imágenes embebidas: sin esto, cualquier texto entraría a la columna y
  // el ticket intentaría dibujarlo como si fuera un logo.
  @Matches(/^data:image\/(png|jpeg|jpg|gif|webp|svg\+xml);base64,/, {
    message: 'El logo tiene que ser una imagen',
  })
  @MaxLength(LOGO_MAX_CARACTERES, { message: 'El logo pesa demasiado: usa una imagen más chica' })
  logo?: string | null;
}
