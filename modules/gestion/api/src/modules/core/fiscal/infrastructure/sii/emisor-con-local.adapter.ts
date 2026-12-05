import { Injectable } from '@nestjs/common';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { LocalActivoPort } from '../../domain/ports/local-activo.port';
import { EmisorFiscal } from '../../domain/datos-dte-origen';

/**
 * Le agrega al emisor el código de sucursal y la dirección del local desde el
 * que se emite.
 *
 * Va como decorador y no dentro de `EmisorTenantAdapter` porque son dos
 * preguntas distintas: quién emite (el RUT de la empresa, que no cambia) y
 * desde dónde (el local, que cambia con cada request). Encadenarlos deja a cada
 * uno con una sola responsabilidad y permite sacar este sin tocar el otro.
 *
 * Cuando no hay local, o el local no tiene código cargado, el emisor sale igual
 * que antes: el SII entiende la ausencia de `CdgSIISucur` como casa matriz. Lo
 * mismo con la dirección: el documento lleva la del local solo si el local
 * tiene dirección y comuna; si no, la del negocio, como hasta el 24-10-2026.
 * Como el documento guarda su emisor al emitirse, el papel que se imprime
 * después dice la misma dirección que el XML.
 */
@Injectable()
export class EmisorConLocalAdapter implements DatosEmisorPort {
  constructor(
    private readonly interno: DatosEmisorPort,
    private readonly local: LocalActivoPort,
  ) {}

  async obtenerEmisor(): Promise<EmisorFiscal> {
    const emisor = await this.interno.obtenerEmisor();
    const [codigoSucursalSii, direccion] = await Promise.all([this.local.codigoSii(), this.local.direccion()]);
    return {
      ...emisor,
      codigoSucursalSii,
      ...(direccion !== null ? { direccionOrigen: direccion.direccion, comunaOrigen: direccion.comuna } : {}),
    };
  }
}
