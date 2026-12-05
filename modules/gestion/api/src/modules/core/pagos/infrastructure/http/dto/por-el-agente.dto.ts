import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator';

/** La constancia que firmó el agente al terminar un cobro con Getnet o Transbank, tal cual (29-10-2026). */
export class ConstanciaDelAgenteDto {
  @IsString() @IsNotEmpty() @MaxLength(4096) firmado!: string;
  @IsString() @IsNotEmpty() @MaxLength(128) firma!: string;
}

/** Lo que manda la pantalla del administrador al emparejar el computador de la caja con el agente. */
export class AgenteDelLocalDto {
  /** La llave pública de cobros que da el agente en `/identidad`. */
  @IsString() @IsNotEmpty() @MaxLength(64) llaveCobros!: string;
  @IsOptional() @IsString() @MaxLength(64) agenteId?: string | null;
}
