import { Injectable } from '@nestjs/common';
import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { EmisorFiscal } from '../../domain/datos-dte-origen';

@Injectable()
export class EmisorFijoAdapter implements DatosEmisorPort {
  async obtenerEmisor(): Promise<EmisorFiscal> {
    return {
      rut: '76123456-7',
      razonSocial: 'Gestio SpA (Simulada)',
      giro: 'Desarrollo de Software',
      actividadEconomica: [620100],
      direccionOrigen: 'Av Siempre Viva 742',
      comunaOrigen: 'Santiago',
      fechaResolucion: '2026-01-01',
      numeroResolucion: 0,
      codigoSucursalSii: null,
    };
  }
}
