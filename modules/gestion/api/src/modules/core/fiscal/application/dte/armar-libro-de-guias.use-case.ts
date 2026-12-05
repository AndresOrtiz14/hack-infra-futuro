import { DatosEmisorPort } from '../../domain/ports/datos-emisor.port';
import { GuiasDelPeriodoPort } from '../../domain/ports/guias-del-periodo.port';
import { ArchivoDelLibroDeGuiasPort } from '../../domain/ports/archivo-del-libro-de-guias.port';
import { armarLibroDeGuias } from '../../domain/libro-de-guias';
import { PeriodoDelLibroInvalidoException } from '../../fiscal.exceptions';

export interface ArmarLibroDeGuiasInput {
  /** 'AAAA-MM'. */
  periodo: string;
  /**
   * El número de la notificación con que el SII pidió el libro. Si es para
   * guardarlo, sin notificación, va 1, como en la certificación.
   */
  folioNotificacion?: number;
  ahora: Date;
}

/**
 * EL LIBRO DE GUÍAS DE DESPACHO DEL MES, LISTO PARA ENTREGAR AL SII
 * (24-10-2026). Ver `domain/libro-de-guias.ts` para por qué es el único libro
 * que queda. Solo lee y arma el archivo: no lo manda a ninguna parte.
 */
export class ArmarLibroDeGuiasUseCase {
  constructor(
    private readonly emisor: DatosEmisorPort,
    private readonly guias: GuiasDelPeriodoPort,
    private readonly archivo: ArchivoDelLibroDeGuiasPort,
  ) {}

  async execute(input: ArmarLibroDeGuiasInput): Promise<{ nombre: string; xml: string; guias: number }> {
    const coincide = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(input.periodo);
    if (!coincide) throw new PeriodoDelLibroInvalidoException(input.periodo);
    const folioNotificacion = input.folioNotificacion ?? 1;
    if (!Number.isInteger(folioNotificacion) || folioNotificacion < 1) {
      throw new PeriodoDelLibroInvalidoException(input.periodo, 'el número de la notificación tiene que ser un número entero');
    }
    const [anio, mes] = [Number(coincide[1]), Number(coincide[2])];
    const ultimoDia = new Date(Date.UTC(anio, mes, 0)).getUTCDate();
    const desde = `${input.periodo}-01`;
    const hasta = `${input.periodo}-${String(ultimoDia).padStart(2, '0')}`;

    const { resumen, lineas } = armarLibroDeGuias(await this.guias.entre(desde, hasta));
    const emisor = await this.emisor.obtenerEmisor();
    const xml = await this.archivo.armar({
      emisor,
      periodo: input.periodo,
      folioNotificacion,
      resumen,
      lineas,
      momento: input.ahora,
    });
    return { nombre: `libro-de-guias-${input.periodo}.xml`, xml, guias: lineas.length };
  }
}
