import { GuiaDelPeriodo } from '../libro-de-guias';

/** Las guías electrónicas emitidas entre dos días chilenos ('AAAA-MM-DD', inclusive), del ambiente activo. */
export abstract class GuiasDelPeriodoPort {
  abstract entre(desde: string, hasta: string): Promise<GuiaDelPeriodo[]>;
}
