import { ApiProperty } from '@nestjs/swagger';
import { IsString, MaxLength } from 'class-validator';

export class ConectarTuuDto {
  @ApiProperty({
    description:
      'La API key del comercio, del Espacio de trabajo de TUU. Una por negocio, sirve para todas sus máquinas. Se guarda cifrada y nunca se vuelve a mostrar',
  })
  @IsString()
  @MaxLength(300)
  apiKey!: string;
}
