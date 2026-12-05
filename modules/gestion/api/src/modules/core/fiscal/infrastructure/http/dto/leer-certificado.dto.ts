import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsOptional, IsString, MinLength } from 'class-validator';

/**
 * El certificado digital, tal como lo entregó la autoridad certificadora.
 *
 * SOLO ESTOS DOS DATOS. Antes había que escribir a mano el RUT, el número de
 * serie y la fecha de vencimiento, que están adentro del archivo: el
 * comerciante tenía que abrirlo con alguna herramienta y copiarlos bien. Ahora
 * sube el archivo y los leemos nosotros.
 *
 * QUÉ PASA CON EL ARCHIVO: se abre para leer sus datos públicos (RUT, serie,
 * vigencia) y el archivo y la contraseña QUEDAN GUARDADOS, cifrados y en la fila
 * del certificado de este negocio: el SII pide la firma en cada documento. La
 * llave que los abre no está en la base.
 */
export class LeerCertificadoDto {
  @ApiProperty({
    description: 'Contenido del archivo .pfx en base64',
    example: 'MIIKlgIBAzCCClwGCSqGSIb3DQEHAaCCCk0EggpJ...',
  })
  @IsString()
  @MinLength(1)
  pfxBase64!: string;

  @ApiProperty({
    description:
      'La contraseña del certificado. Se usa para abrirlo y queda guardada, cifrada junto al archivo: sin ella no se puede firmar.',
    example: '••••••',
  })
  @IsString()
  @MinLength(1)
  password!: string;

  @ApiPropertyOptional({
    description:
      'Cambiar el certificado aunque venza antes que el vigente. Sin esto, uno que vence antes se rechaza para que el comerciante lo confirme.',
  })
  @IsOptional()
  @IsBoolean()
  reemplazarAunqueVenzaAntes?: boolean;
}
