import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsString, MinLength, ValidateNested } from 'class-validator';

export class DestinoDeUnMedioDto {
  @ApiProperty({ enum: ['efectivo', 'transferencia', 'debito', 'credito', 'cheque'] })
  @IsIn(['efectivo', 'transferencia', 'debito', 'credito', 'cheque'])
  medio!: string;

  @ApiProperty({ example: 'c1c2...', description: 'La cuenta a la que entra ese medio' })
  @IsString()
  @MinLength(1)
  cuentaId!: string;
}

export class GuardarDestinoPorMedioDto {
  @ApiProperty({
    type: [DestinoDeUnMedioDto],
    description: 'El mapa COMPLETO del local activo: lo que no viene se borra',
  })
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => DestinoDeUnMedioDto)
  destinos!: DestinoDeUnMedioDto[];
}
