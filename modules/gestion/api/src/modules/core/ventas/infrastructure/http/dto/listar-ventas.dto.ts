import { ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsISO8601, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { LIMITE_MAXIMO, LIMITE_POR_DEFECTO } from '../../../domain/repositories/filtro-comprobantes';

const ESTADOS = ['borrador', 'emitida', 'congelada', 'anulada', 'rechazada'];

/**
 * Los filtros de `GET /ventas`. Todos opcionales: sin ninguno se devuelven las
 * `LIMITE_POR_DEFECTO` ventas más recientes, que es lo que necesita casi toda
 * pantalla salvo el listado grande.
 */
export class ListarVentasDto {
  @ApiPropertyOptional({ description: 'Fecha ISO desde la cual listar (inclusive)' })
  @IsOptional()
  @IsISO8601()
  desde?: string;

  @ApiPropertyOptional({ description: 'Fecha ISO hasta la cual listar (inclusive)' })
  @IsOptional()
  @IsISO8601()
  hasta?: string;

  @ApiPropertyOptional({
    description: 'Estados a incluir. Repetible (?estado=emitida&estado=congelada) o separado por comas.',
    isArray: true,
    enum: ESTADOS,
  })
  @IsOptional()
  // Un solo `?estado=emitida` llega como string y `IsArray` lo rechazaría; dos
  // llegan como arreglo. Se normaliza a arreglo antes de validar.
  @Transform(({ value }) =>
    (Array.isArray(value) ? value : String(value).split(','))
      .map((v: string) => v.trim())
      .filter((v: string) => v.length > 0),
  )
  @IsArray()
  @IsIn(ESTADOS, { each: true })
  estado?: string[];

  /**
   * Lo que se escribió en el buscador de Mis ventas.
   *
   * Es UN campo y no uno por cosa a propósito: el que busca escribe "17",
   * "Jamón" o "Pérez" en la misma casilla y no elige antes qué está buscando.
   * Qué se mira con ese texto está en `condicionDeBusqueda()`.
   *
   * El tope de largo no es por la base sino por el ruido: un pegote de mil
   * caracteres no es una búsqueda, y así la consulta no se come un LIKE
   * gigante.
   */
  @ApiPropertyOptional({
    description: 'Texto del buscador: número del papel o correlativo, nombre de producto, nombre o RUT del cliente.',
    maxLength: 100,
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MaxLength(100)
  busca?: string;

  @ApiPropertyOptional({
    description: 'Con qué se pagó: efectivo, debito, credito, transferencia... o fiado (venta sin cobro).',
    maxLength: 30,
  })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  medioPago?: string;

  @ApiPropertyOptional({ description: 'Quién atendió: el id de la persona que hizo la venta.' })
  @IsOptional()
  @IsUUID()
  vendedorId?: string;

  @ApiPropertyOptional({ description: 'De qué cliente: sus ventas, para "Últimas compras" de su ficha.' })
  @IsOptional()
  @IsUUID()
  clienteId?: string;

  @ApiPropertyOptional({ default: LIMITE_POR_DEFECTO, maximum: LIMITE_MAXIMO })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(1)
  limite?: number;

  @ApiPropertyOptional({ default: 0 })
  @IsOptional()
  @Transform(({ value }) => Number(value))
  @IsInt()
  @Min(0)
  offset?: number;
}
