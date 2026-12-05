import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

export class ConectarPegandoCredencialDto {
  @ApiProperty({
    description:
      'La credencial de la cuenta del dueño: el Access Token de producción en Mercado Pago, la API key del comercio en TUU. Se guarda cifrada y nunca se vuelve a mostrar',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(300)
  credencial!: string;
}
