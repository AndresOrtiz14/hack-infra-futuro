import { FoliosDeLaCajaRepository } from '../../domain/repositories/folios-de-la-caja.repository';

/** Folios seguidos de un mismo tipo: del 1201 al 1230. */
export interface RangoDeFolios {
  tipoDte: number;
  desde: number;
  hasta: number;
}

export interface CajaInstaladaConSusFolios {
  dispositivoId: string;
  /** El local del último bloque que apartó. */
  sucursalId: string;
  local: string | null;
  apartados: number;
  usados: number;
  sinUsar: number;
  anulados: number;
  /** Los números que todavía puede imprimir, en rangos seguidos. */
  rangosSinUsar: RangoDeFolios[];
  rangosAnulados: RangoDeFolios[];
  ultimoApartadoEn: Date;
  /** Cuándo subió la última venta con un folio de esta caja; `null` si nunca. */
  ultimoUsoEn: Date | null;
}

/** Los números en rangos seguidos, del menor al mayor. */
export function enRangos(tipoDte: number, folios: readonly number[]): RangoDeFolios[] {
  const rangos: RangoDeFolios[] = [];
  for (const folio of [...new Set(folios)].sort((a, b) => a - b)) {
    const ultimo = rangos[rangos.length - 1];
    if (ultimo !== undefined && folio === ultimo.hasta + 1) ultimo.hasta = folio;
    else rangos.push({ tipoDte, desde: folio, hasta: folio });
  }
  return rangos;
}

/**
 * LAS CAJAS INSTALADAS DEL NEGOCIO, CON SUS FOLIOS (30-10-2026), para que
 * quien administra la boleta electrónica vea qué tiene apartado cada una y
 * pueda anular lo de una caja que se perdió.
 *
 * "Usado" es lo que el servidor ya recibió: una caja con ventas sin internet
 * que todavía no subió muestra esos folios como sin usar. Por eso la última
 * vez que usó uno importa: una caja que vende todos los días y lleva una
 * semana sin subir nada es la que hay que mirar.
 */
export class VerCajasInstaladasUseCase {
  constructor(private readonly folios: FoliosDeLaCajaRepository) {}

  async execute(): Promise<CajaInstaladaConSusFolios[]> {
    const porTipo = await this.folios.porCaja();
    const cajas = new Map<string, CajaInstaladaConSusFolios>();
    for (const t of porTipo) {
      const caja = cajas.get(t.dispositivoId) ?? {
        dispositivoId: t.dispositivoId,
        sucursalId: t.sucursalId,
        local: t.local,
        apartados: 0,
        usados: 0,
        sinUsar: 0,
        anulados: 0,
        rangosSinUsar: [],
        rangosAnulados: [],
        ultimoApartadoEn: t.ultimoApartadoEn,
        ultimoUsoEn: null,
      };
      // El local es el del bloque más nuevo, de cualquier tipo.
      if (t.ultimoApartadoEn > caja.ultimoApartadoEn) {
        caja.ultimoApartadoEn = t.ultimoApartadoEn;
        caja.sucursalId = t.sucursalId;
        caja.local = t.local;
      }
      if (t.ultimoUsoEn !== null && (caja.ultimoUsoEn === null || t.ultimoUsoEn > caja.ultimoUsoEn)) {
        caja.ultimoUsoEn = t.ultimoUsoEn;
      }
      caja.apartados += t.apartados;
      caja.usados += t.usados;
      caja.sinUsar += t.sinUsar.length;
      caja.anulados += t.anulados.length;
      caja.rangosSinUsar.push(...enRangos(t.tipoDte, t.sinUsar));
      caja.rangosAnulados.push(...enRangos(t.tipoDte, t.anulados));
      cajas.set(t.dispositivoId, caja);
    }
    return [...cajas.values()].sort(
      (a, b) => b.ultimoApartadoEn.getTime() - a.ultimoApartadoEn.getTime(),
    );
  }
}
