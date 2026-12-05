import { PLANES_QUE_SE_RECIBEN } from '../../../application/plan/precios-por-plan';
import { MENSAJE_PLAN_NO_SE_OFRECE } from '../../../tenancy.exceptions';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsEmail, IsIn, IsObject, IsOptional, IsString, MaxLength, MinLength, ValidateNested } from 'class-validator';

/**
 * QUIÉN VA A ENTRAR AL NEGOCIO, y con qué clave.
 *
 * La elige quien se registra. Antes salía de una variable de entorno del
 * servidor: eso sirve cuando el alta la hace el dueño a mano y le dicta la
 * clave al cliente, pero en un registro de verdad significa que o todos los
 * negocios comparten la misma clave, o nadie sabe cuál es.
 */
export class AdminInicialDto {
  @ApiPropertyOptional({ example: 'admin', description: 'Por defecto "admin"' })
  @IsOptional()
  @IsString()
  username?: string;

  @ApiProperty({ example: '••••••••', description: 'Mínimo 8 caracteres. No se guarda en claro.' })
  @IsString()
  @MinLength(8, { message: 'La clave necesita al menos 8 caracteres' })
  @MaxLength(128, { message: 'La clave puede tener hasta 128 caracteres' })
  password!: string;
}

/**
 * Códigos de rubro válidos: los cuatro de hoy y los tres que se juntaron el
 * 24-10-2026 (`generico`, `verduleria`, `bodega`), que el dominio traduce
 * (`RUBROS_QUE_SE_JUNTARON`). Se siguen aceptando para que un registro hecho
 * desde la vitrina de antes, o un enlace guardado, no responda 400.
 */
const RUBROS = [
  'almacen',
  'botilleria',
  'panaderia',
  'distribuidora',
  'generico',
  'verduleria',
  'bodega',
] as const;

export class RegistrarTenantDto {
  @ApiProperty({ example: 'El Trago', maxLength: 120 })
  @IsString()
  @MinLength(1)
  // Sin tope, un nombre de 700 letras llegaba hasta la base y volvía como
  // "Error interno del servidor" (el nombre de la persona es de 255).
  @MaxLength(120, { message: 'El nombre del negocio puede tener hasta 120 caracteres' })
  nombre!: string;

  @ApiProperty({ example: 'eltrago', description: 'Subdominio (3 a 40 chars, minúsculas, dígitos y guiones internos)' })
  @IsString()
  subdominio!: string;

  @ApiProperty({ enum: RUBROS, example: 'botilleria', description: 'Rubro del negocio' })
  @IsIn(RUBROS)
  rubro!: string;

  /**
   * A dónde escribirle al dueño.
   *
   * Opcional en el contrato porque el alta también la hacemos nosotros al
   * migrar a un cliente que ya viene andando. En el registro por pantalla se
   * pide siempre: es lo único con lo que se puede recuperar una cuenta perdida.
   */
  @ApiPropertyOptional({ example: 'rosa@losaromos.cl', description: 'Correo del dueño' })
  @IsOptional()
  @IsEmail({}, { message: 'Revisa el correo, parece que le falta algo' })
  email?: string;

  /**
   * El token de Google, si se registró con su cuenta.
   *
   * Cuando viene, el correo del negocio sale de acá y no de `email`: lo que la
   * persona tipeó no prueba nada, y este correo es la llave para recuperar el
   * acceso. Un token que no valga corta el alta.
   */
  @ApiPropertyOptional({ description: 'Credencial de Google, si se registró con su cuenta' })
  @IsOptional()
  @IsString()
  googleIdToken?: string;

  /**
   * La respuesta de la casilla del captcha (Cloudflare Turnstile), si la
   * pantalla la mostró (29-11-2026, #141). Se exige solo con el captcha
   * encendido en el servidor; un front de antes no la manda y sin captcha
   * sigue andando igual.
   */
  @ApiPropertyOptional({ description: 'Respuesta del captcha, si la instalación lo pide' })
  @IsOptional()
  @IsString()
  @MaxLength(4096)
  captcha?: string;

  @ApiPropertyOptional({ example: '76.123.456-7', description: 'RUT del contribuyente' })
  @IsOptional()
  @IsString()
  rut?: string | null;

  // Solo los planes que se venden: nadie nace en Pro desde el 15-09-2026.
  @ApiPropertyOptional({ enum: PLANES_QUE_SE_RECIBEN, example: 'inicio', description: "Plan inicial (por defecto 'inicio')" })
  @IsOptional()
  @IsIn(PLANES_QUE_SE_RECIBEN, { message: MENSAJE_PLAN_NO_SE_OFRECE })
  plan?: string;

  /** Obligatorio en producción: sin esto el negocio nace con una clave que nadie conoce. */
  @ApiPropertyOptional({ type: AdminInicialDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => AdminInicialDto)
  admin?: AdminInicialDto;

  /**
   * La casilla "Acepto los Términos y condiciones y la Política de privacidad".
   * Obligatoria en producción: sin ella el alta responde 400 `TERMINOS_NO_ACEPTADOS`.
   */
  @ApiPropertyOptional({ example: true, description: 'Obligatorio en producción' })
  @IsOptional()
  @IsBoolean()
  aceptaTerminos?: boolean;

  /** Qué versión de los términos se mostró y se aceptó. Va junto con `aceptaTerminos`. */
  @ApiPropertyOptional({ example: '2026-09-15', description: 'La versión de los términos que se aceptó' })
  @IsOptional()
  @IsString()
  @MaxLength(40)
  versionTerminos?: string;

  /**
   * Lo que contestó a las preguntas del alta: Sí o No a cada una. Las claves
   * las da `GET /tenants/preguntas-del-alta`. Una clave que no existe, o un
   * valor que no es Sí ni No, se ignora; la que falta sale de lo que su rubro
   * deja marcado.
   */
  @ApiPropertyOptional({
    example: { emite: true, stock: true, fiado: false },
    description: 'Respuestas a las preguntas del alta (clave: true o false)',
  })
  @IsOptional()
  @IsObject({ message: 'Las respuestas van como { pregunta: true o false }' })
  respuestas?: Record<string, boolean>;
}
