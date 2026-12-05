import { randomUUID } from 'node:crypto';
import { TenantScopedStore } from '@shared/infrastructure/tenant-scoped-store';
import { CafRepository } from '../../../domain/repositories/caf.repository';
import { FolioAnuladoRepository } from '../../../domain/repositories/folio-anulado.repository';
import {
  AnulacionDeLaCaja,
  cuantosCaben,
  FolioAnuladoDeLaCaja,
  FolioDeLaCajaDeUnaVenta,
  FoliosDeLaCajaRepository,
  FoliosDeUnaCajaPorTipo,
  FoliosSinUsarAlTope,
  PedidoDeFoliosDeLaCaja,
  ReservaDeFoliosDeLaCaja,
  ResultadoDeApartarFolio,
  UsoDeFolioDeLaCaja,
} from '../../../domain/repositories/folios-de-la-caja.repository';

interface FolioApartado {
  id: string;
  reservaId: string;
  sucursalId: string;
  dispositivoId: string;
  tipoDte: number;
  ambiente: string;
  cafId: string;
  folio: number;
  claveIdempotencia: string | null;
  creadaEn: Date;
  venceEl: string;
  ventaId: string | null;
  usadoEn: Date | null;
  anuladoEn: Date | null;
}

/**
 * Doble en memoria de `FoliosDeLaCajaRepository`, con el mismo contrato que el
 * de Postgres: una fila por folio, el bloque de un solo lote y el contador del
 * lote avanzado por el mismo agregado `Caf`. En memoria no hay candado que
 * probar (un solo proceso); eso lo prueba el test contra la base.
 */
export class InMemoryFoliosDeLaCajaRepository implements FoliosDeLaCajaRepository {
  private readonly filas = new TenantScopedStore<FolioApartado>();

  constructor(
    private readonly cafs: CafRepository,
    private readonly ambiente = 'certificacion',
    /** El registro donde quedan los anulados, como en la base. Sin él no se inscriben. */
    private readonly registroDeAnulados?: FolioAnuladoRepository,
  ) {}

  async apartar(
    pedido: PedidoDeFoliosDeLaCaja,
  ): Promise<{ reserva: ReservaDeFoliosDeLaCaja; yaExistia: boolean } | FoliosSinUsarAlTope | null> {
    if (pedido.claveIdempotencia !== null) {
      const previa = this.agrupar(
        this.todas().filter(
          (f) =>
            f.dispositivoId === pedido.dispositivoId &&
            f.claveIdempotencia === pedido.claveIdempotencia,
        ),
      )[0];
      if (previa !== undefined) return { reserva: previa, yaExistia: true };
    }
    const caf = await this.cafs.cafVigentePara(pedido.tipoDte, pedido.hoy);
    if (caf === null) return null;
    let cantidad = pedido.cantidad;
    if (pedido.topes !== undefined) {
      const sinUsar = await this.sinUsar(pedido);
      const caben = cuantosCaben(pedido.topes, sinUsar);
      if ('tope' in caben) return caben;
      cantidad = Math.min(cantidad, caben.caben);
    }
    const bloque = caf.apartarBloque(cantidad, pedido.hoy);
    await this.cafs.guardar(caf);
    const reservaId = randomUUID();
    for (let folio = bloque.desde; folio <= bloque.hasta; folio++) {
      const id = randomUUID();
      this.filas.current().set(id, {
        id,
        reservaId,
        sucursalId: pedido.sucursalId,
        dispositivoId: pedido.dispositivoId,
        tipoDte: pedido.tipoDte.codigo,
        ambiente: this.ambiente,
        cafId: caf.id.toString(),
        folio,
        claveIdempotencia: pedido.claveIdempotencia,
        creadaEn: pedido.hoy,
        venceEl: caf.diaVencimiento(),
        ventaId: null,
        usadoEn: null,
        anuladoEn: null,
      });
    }
    const [reserva] = this.agrupar(this.todas().filter((f) => f.reservaId === reservaId));
    return { reserva, yaExistia: false };
  }

  delDispositivo(dispositivoId: string): Promise<ReservaDeFoliosDeLaCaja[]> {
    return Promise.resolve(
      this.agrupar(this.todas().filter((f) => f.dispositivoId === dispositivoId)),
    );
  }

  anotarEnLaVenta(uso: UsoDeFolioDeLaCaja): Promise<ResultadoDeApartarFolio> {
    return Promise.resolve(this.anotar(uso));
  }

  private anotar(uso: UsoDeFolioDeLaCaja): ResultadoDeApartarFolio {
    const propio = this.todas().find((f) => f.ventaId === uso.ventaId);
    if (propio !== undefined) {
      return propio.folio === uso.folio && propio.tipoDte === uso.tipoDte.codigo
        ? 'ya_era_suyo'
        : 'la_venta_tiene_otro';
    }
    const fila = this.todas().find(
      (f) => f.tipoDte === uso.tipoDte.codigo && f.folio === uso.folio,
    );
    if (fila === undefined) return 'no_esta_apartado';
    if (fila.dispositivoId !== uso.dispositivoId) return 'de_otra_caja';
    if (fila.ventaId !== null) return 'usado_por_otra_venta';
    if (fila.anuladoEn !== null) return 'anulado';
    fila.ventaId = uso.ventaId;
    fila.usadoEn = uso.usadoEn;
    return 'apartado';
  }

  deLaVenta(ventaId: string): Promise<FolioDeLaCajaDeUnaVenta | null> {
    const fila = this.todas().find((f) => f.ventaId === ventaId);
    if (fila === undefined) return Promise.resolve(null);
    return Promise.resolve({
      ventaId,
      dispositivoId: fila.dispositivoId,
      tipoDte: fila.tipoDte,
      folio: fila.folio,
      cafId: fila.cafId,
      ambiente: fila.ambiente,
    });
  }

  porCaja(): Promise<FoliosDeUnaCajaPorTipo[]> {
    const grupos = new Map<string, FolioApartado[]>();
    for (const fila of [...this.todas()].sort((a, b) => a.folio - b.folio)) {
      const clave = `${fila.dispositivoId}|${fila.tipoDte}`;
      grupos.set(clave, [...(grupos.get(clave) ?? []), fila]);
    }
    const maximo = (fechas: Array<Date | null>): Date | null =>
      fechas.reduce<Date | null>((m, f) => (f !== null && (m === null || f > m) ? f : m), null);
    const resumenes = [...grupos.values()].map((filas) => {
      const ultima = [...filas].sort((a, b) => b.creadaEn.getTime() - a.creadaEn.getTime())[0];
      return {
        dispositivoId: ultima.dispositivoId,
        sucursalId: ultima.sucursalId,
        local: null,
        tipoDte: ultima.tipoDte,
        apartados: filas.length,
        usados: filas.filter((f) => f.ventaId !== null).length,
        sinUsar: filas.filter((f) => f.ventaId === null && f.anuladoEn === null).map((f) => f.folio),
        anulados: filas.filter((f) => f.ventaId === null && f.anuladoEn !== null).map((f) => f.folio),
        ultimoApartadoEn: ultima.creadaEn,
        ultimoUsoEn: maximo(filas.map((f) => f.usadoEn)),
      };
    });
    return Promise.resolve(
      resumenes.sort((a, b) => b.ultimoApartadoEn.getTime() - a.ultimoApartadoEn.getTime()),
    );
  }

  async anularLosSinUsar(anulacion: AnulacionDeLaCaja): Promise<FolioAnuladoDeLaCaja[]> {
    const libres = this.todas()
      .filter(
        (f) => f.dispositivoId === anulacion.dispositivoId && f.ventaId === null && f.anuladoEn === null,
      )
      .sort((a, b) => a.tipoDte - b.tipoDte || a.folio - b.folio);
    for (const fila of libres) {
      fila.anuladoEn = anulacion.anuladoEn;
      await this.registroDeAnulados?.registrarUnaVez({
        tipoDte: fila.tipoDte,
        folio: fila.folio,
        dia: anulacion.dia,
        motivo: anulacion.motivo,
        anuladoEn: anulacion.anuladoEn,
      });
    }
    return libres.map((f) => ({ tipoDte: f.tipoDte, folio: f.folio }));
  }

  /** Igual que en la base: sin usar ni anular, de ese tipo, y de un lote que no venció. */
  private async sinUsar(pedido: PedidoDeFoliosDeLaCaja): Promise<{ deLaCaja: number; delNegocio: number }> {
    const libres = this.todas().filter(
      (f) => f.tipoDte === pedido.tipoDte.codigo && f.ventaId === null && f.anuladoEn === null,
    );
    const vigentes = new Set(
      (await this.cafs.listar()).filter((c) => !c.estaVencido(pedido.hoy)).map((c) => c.id.toString()),
    );
    const cuentan = libres.filter((f) => vigentes.has(f.cafId));
    return {
      deLaCaja: cuentan.filter((f) => f.dispositivoId === pedido.dispositivoId).length,
      delNegocio: cuentan.length,
    };
  }

  private todas(): FolioApartado[] {
    return [...this.filas.current().values()].filter((f) => f.ambiente === this.ambiente);
  }

  private agrupar(filas: FolioApartado[]): ReservaDeFoliosDeLaCaja[] {
    const porReserva = new Map<string, FolioApartado[]>();
    for (const fila of [...filas].sort((a, b) => a.folio - b.folio)) {
      porReserva.set(fila.reservaId, [...(porReserva.get(fila.reservaId) ?? []), fila]);
    }
    return [...porReserva.values()].map((bloque) => ({
      reservaId: bloque[0].reservaId,
      dispositivoId: bloque[0].dispositivoId,
      sucursalId: bloque[0].sucursalId,
      tipoDte: bloque[0].tipoDte,
      cafId: bloque[0].cafId,
      desde: bloque[0].folio,
      hasta: bloque[bloque.length - 1].folio,
      creadaEn: bloque[0].creadaEn,
      venceEl: bloque[0].venceEl,
      usados: bloque.filter((f) => f.ventaId !== null).map((f) => f.folio),
      anulados: bloque.filter((f) => f.anuladoEn !== null).map((f) => f.folio),
    }));
  }
}
