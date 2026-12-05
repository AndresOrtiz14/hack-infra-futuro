import { Injectable } from '@nestjs/common';
import { NombresDeUsuariosQuery } from '../../../identidad/infrastructure/persistence/typeorm/nombres-de-usuarios.query';
import { CierreDelHistorial, FiltrosDelHistorial, HistorialDeCierresPort } from '../../application/ports/historial-de-cierres.port';
import { HistorialDeCierresQuery, RetiroDelTurno } from '../persistence/typeorm/historial-de-cierres.query';
import { CierreCajaOrmEntity } from '../persistence/typeorm/cierre-caja.orm-entity';

/**
 * Junta las dos mitades del historial: los cierres salen de la tabla de
 * tesorería y los NOMBRES de la de usuarios (identidad). Mismo patrón que
 * `IdentidadVendedorAdapter` en ventas: dos consultas en lote, cada módulo
 * lee su propia tabla.
 */
@Injectable()
export class IdentidadHistorialDeCierresAdapter implements HistorialDeCierresPort {
  constructor(
    private readonly cierres: HistorialDeCierresQuery,
    private readonly usuarios: NombresDeUsuariosQuery,
  ) {}

  async listar(filtros: FiltrosDelHistorial, limite: number): Promise<CierreDelHistorial[]> {
    const filas = await this.cierres.listar(filtros, limite);
    const ids = filas.flatMap((f) => [f.usuarioId, f.usuarioCierreId]).filter((id): id is string => Boolean(id));
    const [nombres, retiros, ajustes, reabribles, locales] = await Promise.all([
      this.usuarios.nombresDe(ids),
      this.cierres.retirosDe(filas),
      this.cierres.ajustesAlAbrirDe(filas),
      this.cierres.ultimosDeCadaCaja(),
      this.cierres.localesDe(filas),
    ]);
    return filas.map((f) =>
      this.aDTO(f, nombres, retiros.get(f.id) ?? [], ajustes.get(f.id) ?? 0, reabribles, locales.get(f.id) ?? null),
    );
  }

  async buscar(cierreId: string): Promise<CierreDelHistorial | null> {
    const fila = await this.cierres.buscar(cierreId);
    if (fila === null) return null;
    const ids = [fila.usuarioId, fila.usuarioCierreId].filter((id): id is string => Boolean(id));
    const [nombres, retiros, ajustes, reabribles, locales] = await Promise.all([
      this.usuarios.nombresDe(ids),
      this.cierres.retirosDe([fila]),
      this.cierres.ajustesAlAbrirDe([fila]),
      this.cierres.ultimosDeCadaCaja(),
      this.cierres.localesDe([fila]),
    ]);
    return this.aDTO(fila, nombres, retiros.get(fila.id) ?? [], ajustes.get(fila.id) ?? 0, reabribles, locales.get(fila.id) ?? null);
  }

  private aDTO(
    f: CierreCajaOrmEntity,
    nombres: Map<string, string>,
    retiros: RetiroDelTurno[],
    ajusteAlAbrir: number,
    reabribles: Set<string>,
    local: { id: string; nombre: string } | null,
  ): CierreDelHistorial {
    const tieneResumen =
      f.resumenCobros !== null &&
      f.resumenEgresos !== null &&
      f.resumenVentasDelDia !== null &&
      f.resumenSaldoInicial !== null &&
      f.resumenSaldoFinal !== null;
    return {
      id: f.id,
      cuentaId: f.cuentaId,
      sucursalId: f.sucursalId ?? local?.id ?? null,
      local: local?.nombre ?? null,
      fecha: f.fecha.toISOString(),
      cerradoEn: f.cerradoEn?.toISOString() ?? null,
      corteDelLocal: f.corteDelLocal?.toISOString() ?? null,
      estado: f.estado === 'cerrado' ? 'cerrado' : f.estado === 'reemplazado' ? 'reemplazado' : 'abierto',
      reemplazadoPor: f.reemplazadoPor ?? null,
      motivoReapertura: f.motivoReapertura ?? null,
      saldoAlAbrir: f.saldoAlAbrir,
      resumen: tieneResumen
        ? {
            cobros: f.resumenCobros as number,
            egresos: f.resumenEgresos as number,
            ventasDelDia: f.resumenVentasDelDia as number,
            saldoInicial: f.resumenSaldoInicial as number,
            saldoFinal: f.resumenSaldoFinal as number,
            descuadre:
              (f.resumenSaldoFinal as number) -
              ((f.resumenSaldoInicial as number) + (f.resumenCobros as number) - (f.resumenEgresos as number)),
          }
        : null,
      billetaje: f.billetaje,
      lineas: (f.lineas ?? []).map((l) => ({
        medio: l.medio,
        esperado: l.esperado,
        declarado: l.declarado,
        descuadre: l.declarado === null ? null : l.declarado - l.esperado,
        operaciones: l.operaciones ?? null,
      })),
      sinVoucher: f.sinVoucher ?? false,
      retiros,
      retirosTotal: retiros.reduce((s, r) => s + r.monto, 0),
      abrioPor: (f.usuarioId && nombres.get(f.usuarioId)) || null,
      cerroPor: (f.usuarioCierreId && nombres.get(f.usuarioCierreId)) || null,
      ajusteAlAbrir,
      reabrible: reabribles.has(f.id),
    };
  }
}
