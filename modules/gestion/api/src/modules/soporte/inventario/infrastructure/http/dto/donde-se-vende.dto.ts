import { ApiProperty } from '@nestjs/swagger';
import { IsBoolean, IsUUID } from 'class-validator';

export class CambiarDondeSeVendeDto {
  @ApiProperty({ description: 'El local donde se prende o se apaga' })
  @IsUUID()
  sucursalId!: string;

  @ApiProperty({ description: 'true: se vende ahí; false: no aparece en el mostrador ni en el conteo de ese local' })
  @IsBoolean()
  seVende!: boolean;
}
