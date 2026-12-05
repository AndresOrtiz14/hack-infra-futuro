import { ApiProperty } from '@nestjs/swagger';
import { IsNotEmpty, IsString, MaxLength } from 'class-validator';

/**
 * Lo único que manda la pasarela: un token. Llega como formulario
 * (`application/x-www-form-urlencoded`), que es como notifica Flow, o como JSON
 * desde la página simulada. No prueba nada: con él se le pregunta a la pasarela.
 */
export class TokenDeLaPasarelaDto {
  @ApiProperty({ example: '41097C28B5BD78C77F589FE4BC59E18AC333F9EU' })
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  token!: string;
}
