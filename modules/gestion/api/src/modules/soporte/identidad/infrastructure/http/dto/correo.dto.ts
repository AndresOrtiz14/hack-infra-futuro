import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsEmail, IsString, MinLength, IsOptional, Matches, Length, MaxLength } from 'class-validator';

/** Más largo que esto no es una dirección: se deja tal cual para que `@Length` lo rechace. */
const LARGO_MAXIMO_ESCRITO = 100;

/**
 * Lo escrito en "empresa", llevado a la forma de un subdominio, igual que lo
 * hace la pantalla de entrar antes de preguntar por él (`normalizarEmpresa` en
 * el front): "ElSol.higestio.com" y "Almacén Rosa" son "elsol" y "almacenrosa".
 * Sin esto, quien escribe el nombre con mayúscula o tilde no podría pedir el
 * enlace, aunque el negocio se haya encontrado bien.
 *
 * Sin expresiones que retrocedan: se corta con `indexOf`. Antes eran
 * `/\.higestio\.com.*$/` y `/\/.*$/`, que con ".higestio.com" repetido miles
 * de veces y un salto de línea al final se volvían cuadráticas (260 KB, diez
 * segundos sin contestar), y este cuerpo lo manda cualquiera sin sesión. Y lo
 * muy largo ni se mira.
 */
function comoSubdominio({ value }: { value: unknown }): unknown {
  if (typeof value !== 'string' || value.length > LARGO_MAXIMO_ESCRITO) return value;
  let texto = value.trim().toLowerCase();
  for (const protocolo of ['https://', 'http://']) {
    if (texto.startsWith(protocolo)) texto = texto.slice(protocolo.length);
  }
  const dominio = texto.indexOf('.higestio.com');
  if (dominio >= 0) texto = texto.slice(0, dominio);
  const barra = texto.indexOf('/');
  if (barra >= 0) texto = texto.slice(0, barra);
  return texto
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^a-z0-9-]/g, '');
}

export class OlvideMiClaveDto {
  @ApiProperty({ example: 'rosa@losaromos.cl' })
  @IsEmail({}, { message: 'Revisa el correo, parece que le falta algo' })
  email!: string;

  @ApiPropertyOptional({
    example: 'losaromos',
    description: 'El subdominio del negocio. Si no viene, se busca el correo en todos los negocios.',
  })
  @IsOptional()
  @Transform(comoSubdominio)
  @IsString()
  // La misma regla que el subdominio de un negocio (`Subdominio` en tenancy):
  // 3 a 40, minúsculas, números y guiones que no van ni al principio ni al
  // final. Ya no arma el enlace (ese sale de la dirección guardada), pero lo que
  // no puede ser una dirección no tiene por qué entrar.
  @Length(3, 40, { message: 'Revisa la dirección del negocio: es la parte corta, como "elsol"' })
  @Matches(/^[a-z0-9](?:[a-z0-9-]*[a-z0-9])?$/, {
    message: 'Revisa la dirección del negocio: es la parte corta, como "elsol"',
  })
  empresa?: string;
}

export class NuevaClaveDto {
  @ApiProperty({ description: 'El token que venía en el enlace del correo' })
  @IsString()
  token!: string;

  @ApiProperty({ example: '••••••••', description: 'Mínimo 8 caracteres' })
  @IsString()
  @MinLength(8, { message: 'La clave necesita al menos 8 caracteres' })
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  password!: string;
}

export class VerificarCorreoDto {
  @ApiProperty({ description: 'El token que venía en el enlace del correo' })
  @IsString()
  token!: string;
}

export class LoginConGoogleDto {
  @ApiProperty({ description: 'El token que Google le entregó al navegador' })
  @IsString()
  idToken!: string;
}
