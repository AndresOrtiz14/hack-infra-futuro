import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { CODIGOS_TIPO_NOTIFICACION } from '../../../domain/value-objects/tipo-notificacion.vo';

export class CrearNotificacionDto {
  @ApiProperty({
    enum: CODIGOS_TIPO_NOTIFICACION,
    example: 'stock_bajo',
    description: 'Tipo de la notificación (catálogo cerrado del VO TipoNotificacion)',
  })
  @IsIn(CODIGOS_TIPO_NOTIFICACION as readonly string[])
  tipo!: string;

  @ApiProperty({ example: 'Stock bajo en Cerveza Cristal 1L' })
  @IsString()
  @MinLength(1)
  // La columna es de 255: más largo llegaba a la base y volvía como error interno.
  @MaxLength(255, { message: 'El título puede tener hasta 255 caracteres' })
  titulo!: string;

  @ApiPropertyOptional({ example: 'Quedan 3 unidades, el mínimo es 6.' })
  @IsOptional()
  @IsString()
  // Sin tope cabían los 2 MB del cuerpo, y viajan en cada lectura de la campana.
  @MaxLength(2000, { message: 'El mensaje puede tener hasta 2.000 caracteres' })
  mensaje?: string;

  @ApiPropertyOptional({
    example: '3b0f2c1e-8a7d-4c9b-9e5a-1f2d3c4b5a6e',
    description: 'Destinatario; omitido/null = la ve todo el tenant',
  })
  @IsOptional()
  @IsUUID()
  destinatarioId?: string;

  @ApiPropertyOptional({
    description: 'Id del evento/agregado de origen, para idempotencia (uso interno de los handlers de eventos)',
  })
  @IsOptional()
  @IsString()
  @MaxLength(150, { message: 'La referencia puede tener hasta 150 caracteres' })
  referenciaId?: string;
}
