import { EmisorFiscal } from '../datos-dte-origen';

export abstract class DatosEmisorPort {
  abstract obtenerEmisor(): Promise<EmisorFiscal>;
}
