import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsArray, IsDate, IsIn, IsOptional, IsString, IsUUID, MaxLength, ValidateNested, IsBoolean } from 'class-validator';
import { LineaVentaDto } from './linea-venta.dto';

/** Abre una venta en borrador (boleta, factura o comprobante interno) con ítems iniciales opcionales. */
export class CrearComprobanteDto {
  @ApiProperty({
    enum: ['boleta', 'factura', 'ticket'],
    example: 'boleta',
    description:
      'Tipo comercial del documento. `ticket` es un COMPROBANTE INTERNO: registra la venta ' +
      '(descuenta stock, mueve la caja) pero NO genera ningún DTE ni consume folios, para el ' +
      'comercio que emite sus documentos tributarios en otro sistema.',
  })
  @IsIn(['boleta', 'factura', 'ticket'])
  tipoDocumento!: string;

  @ApiProperty({
    example: '3a7c1e90-0000-4000-8000-0000000000aa',
    description: 'Id del cliente (referencia al módulo de clientes)',
  })
  @IsUUID()
  clienteId!: string;

  @ApiProperty({ example: '2026-07-10T12:00:00.000Z', description: 'Fecha del documento (ISO 8601)' })
  @Type(() => Date)
  @IsDate()
  fecha!: Date;

  @ApiProperty({ enum: ['contado', 'credito', 'sin_costo'], example: 'contado', description: 'Forma de pago de la venta' })
  @IsIn(['contado', 'credito', 'sin_costo'])
  formaPago!: string;

  @ApiPropertyOptional({
    example: 'pos-8f3a2b1c',
    maxLength: 100,
    description:
      'Identifica UN intento de cobro. Dos llamadas con la misma clave son el mismo cobro: la ' +
      'segunda devuelve la venta de la primera en vez de crear otra. Sin esto, un reintento por ' +
      'red caída duplica la venta, el stock descontado y la plata declarada.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  claveIdempotencia?: string;

  @ApiPropertyOptional({
    description:
      'Id de la guía de despacho que esta venta factura. Si viene, inventario NO descuenta stock ' +
      'al emitirla: la mercadería ya salió al despacharla.',
  })
  @IsOptional()
  @IsUUID()
  remitoOrigenId?: string;

  @ApiPropertyOptional({
    description:
      'La autorización de un administrador para un descuento a mano sobre el tope del negocio, ' +
      'tal como la devuelve POST /mostrador/autorizar-descuento. Sin ella, un renglón sobre el ' +
      'tope no deja crear la venta (409 DESCUENTO_SIN_AUTORIZAR).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  autorizacionDescuentoId?: string;

  @ApiPropertyOptional({
    description:
      'La autorización de un administrador para vender sin boleta (`ticket`) en un negocio que emite ' +
      'con el SII, tal como la devuelve POST /mostrador/autorizar-interno. Sin ella, ese negocio no ' +
      'puede abrir una venta interna (409 INTERNO_SIN_AUTORIZAR).',
  })
  @IsOptional()
  @IsString()
  @MaxLength(64)
  autorizacionInternoId?: string;

  @ApiPropertyOptional({ type: [LineaVentaDto], description: 'Ítems iniciales del borrador' })
  @IsOptional()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => LineaVentaDto)
  lineas?: LineaVentaDto[];

  @ApiPropertyOptional({
    description:
      'La caja del local está cerrada y quien vende dijo que sí: la venta queda fuera del cuadre. ' +
      'Sin esto, una venta al contado con la caja cerrada contesta 409 CAJA_CERRADA_AL_VENDER.',
  })
  @IsOptional()
  @IsBoolean()
  conCajaCerrada?: boolean;
}
