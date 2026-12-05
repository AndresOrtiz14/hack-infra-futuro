import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsOptional, ValidateIf, ValidateNested } from 'class-validator';
import { ContactoClienteDto } from './contacto-cliente.dto';

export class EditarContactoClienteDto {
  @ApiProperty({
    type: ContactoClienteDto,
    nullable: true,
    description: 'Datos de contacto; usa null para vaciarlos',
  })
  @ValidateIf((_, value) => value !== null)
  @IsOptional()
  @ValidateNested()
  @Type(() => ContactoClienteDto)
  contacto!: ContactoClienteDto | null;
}
