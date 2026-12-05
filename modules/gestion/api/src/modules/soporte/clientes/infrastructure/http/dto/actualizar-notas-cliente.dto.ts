import { ApiProperty } from '@nestjs/swagger';
import { IsString } from 'class-validator';

export class ActualizarNotasClienteDto {
  @ApiProperty({ example: 'Cliente preferente, despacho sin costo' })
  @IsString()
  notas!: string;
}
