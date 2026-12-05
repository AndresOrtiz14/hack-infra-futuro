import { ApiProperty } from '@nestjs/swagger';
import { Matches } from 'class-validator';

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** Colores del tema del tenant, en formato hex '#RRGGBB' (RN-12). */
export class ActualizarColoresDto {
  @ApiProperty({ example: '#8B1E3F', description: "Color primario en hex '#RRGGBB'" })
  @Matches(HEX, { message: 'primario debe ser un color hex #RRGGBB' })
  primario!: string;

  @ApiProperty({ example: '#F2C14E', description: "Color secundario en hex '#RRGGBB'" })
  @Matches(HEX, { message: 'secundario debe ser un color hex #RRGGBB' })
  secundario!: string;
}
