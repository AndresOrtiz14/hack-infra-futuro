import { ApiProperty } from '@nestjs/swagger';
import { IsOptional, IsString, ValidateIf } from 'class-validator';

export class AsignarRutClienteDto {
  @ApiProperty({
    example: '76.543.210-K',
    nullable: true,
    description: 'RUT del cliente; usa null para quitarlo',
  })
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @IsOptional()
  rut!: string | null;
}
