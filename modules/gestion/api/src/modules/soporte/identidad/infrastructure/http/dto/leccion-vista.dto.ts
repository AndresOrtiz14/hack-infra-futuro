import { ApiProperty } from '@nestjs/swagger';
import { IsString, Matches, MaxLength } from 'class-validator';

/** La parte del sistema cuya lección se vio ('pos', 'caja'). */
export class LeccionVistaDto {
  @ApiProperty({ example: 'caja' })
  @IsString()
  @MaxLength(60)
  @Matches(/^[a-z0-9_-]+$/, { message: 'La lección se nombra con letras minúsculas, números y guiones.' })
  parte!: string;
}
