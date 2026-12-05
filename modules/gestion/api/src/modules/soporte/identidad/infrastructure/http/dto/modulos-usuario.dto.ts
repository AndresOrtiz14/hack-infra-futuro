import { ApiProperty } from '@nestjs/swagger';
import { ArrayNotEmpty, IsArray, IsString } from 'class-validator';

export class ModulosUsuarioDto {
  @ApiProperty({
    example: ['ventas', 'inventario'],
    description: 'Claves de los módulos a otorgar o revocar',
    type: [String],
  })
  @IsArray()
  @ArrayNotEmpty()
  @IsString({ each: true })
  modulos!: string[];
}
