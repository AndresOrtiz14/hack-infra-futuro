import { ApiProperty } from '@nestjs/swagger';
import { IsArray, IsString } from 'class-validator';

/**
 * El conjunto COMPLETO de módulos que quedan encendidos.
 *
 * Es un PUT y no un PATCH a propósito: la pantalla manda el estado final de
 * todos los toggles. Con un parcial habría que inventar cómo se dice "apagá
 * este" y la pantalla tendría que llevar la cuenta de qué cambió.
 */
export class DefinirModulosDto {
  @ApiProperty({ example: ['dashboard', 'ventas', 'clientes'], type: [String] })
  @IsArray()
  @IsString({ each: true })
  claves!: string[];
}
