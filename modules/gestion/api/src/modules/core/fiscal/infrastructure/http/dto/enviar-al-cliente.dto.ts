import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class EnviarAlClienteDto {
  @ApiPropertyOptional({
    example: 'dte@distribuidoradelsur.cl',
    description: 'Si viene, se usa para este envío y queda en la ficha del cliente como su correo de intercambio',
  })
  @IsOptional()
  @IsString()
  @MaxLength(255)
  correo?: string;
}
