export interface DatosFiscalesReceptorDto {
  rut: string | null;
  razonSocial: string;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  /**
   * La razón social como la va a leer el SII: sin lo que no está en su tabla
   * de letras (emojis, símbolos). Vacía = el SII no tiene nombre que leer.
   * Opcional: quien no la calcula no se frena.
   */
  razonSocialAnteElSii?: string;
}

export abstract class ConsultaFiscalReceptorPort {
  abstract consultar(clienteId: string): Promise<DatosFiscalesReceptorDto | null>;
}
