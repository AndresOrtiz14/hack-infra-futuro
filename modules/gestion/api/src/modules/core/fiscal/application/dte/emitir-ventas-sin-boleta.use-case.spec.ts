import { CafRepository } from '../../domain/repositories/caf.repository';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { VentaDetenidaSinBoleta, VentasSinBoletaPort } from '../../domain/ports/ventas-sin-boleta.port';
import { FaltanFoliosParaEmitirException } from '../../fiscal.exceptions';
import { EmitirVentasSinBoletaUseCase } from './emitir-ventas-sin-boleta.use-case';

const HOY = new Date('2026-10-19T15:00:00Z');

function buzon(detenidas: VentaDetenidaSinBoleta[]) {
  const devueltas: string[] = [];
  const pedidas: Array<readonly string[] | null> = [];
  const puerto: VentasSinBoletaPort = {
    detenidas: (ids) => {
      pedidas.push(ids);
      return Promise.resolve(ids === null ? detenidas : detenidas.filter((d) => ids.includes(d.ventaId)));
    },
    devolverALaCola: (filaId) => {
      devueltas.push(filaId);
      return Promise.resolve(true);
    },
  };
  return { puerto, devueltas, pedidas };
}

function folios(conFolios: number[]): CafRepository {
  return {
    cafVigentePara: (tipo: TipoDte) => Promise.resolve(conFolios.includes(tipo.codigo) ? ({} as never) : null),
  } as unknown as CafRepository;
}

const boleta = (n: number, afecta = true): VentaDetenidaSinBoleta => ({
  ventaId: `venta-${n}`,
  filaId: `fila-${n}`,
  tipoDocumento: 'boleta',
  afecta,
});

describe('EmitirVentasSinBoletaUseCase: las ventas que quedaron sin boleta salen apenas hay folios', () => {
  it('con folios, devuelve a la cola cada venta detenida (el reintento que ya existía)', async () => {
    const { puerto, devueltas } = buzon([boleta(1), boleta(2)]);

    const resultado = await new EmitirVentasSinBoletaUseCase(puerto, folios([39])).execute(null, HOY);

    expect(resultado).toEqual({ emitidas: 2, sinFolios: 0 });
    expect(devueltas).toEqual(['fila-1', 'fila-2']);
  });

  it('con una venta elegida, emite solo esa', async () => {
    const { puerto, devueltas, pedidas } = buzon([boleta(1), boleta(2)]);

    await new EmitirVentasSinBoletaUseCase(puerto, folios([39])).execute(['venta-2'], HOY);

    expect(pedidas).toEqual([['venta-2']]);
    expect(devueltas).toEqual(['fila-2']);
  });

  it('sin folios de su documento NO la devuelve: sería repetir el mismo fracaso tres horas', async () => {
    const { puerto, devueltas } = buzon([boleta(1)]);

    await expect(new EmitirVentasSinBoletaUseCase(puerto, folios([])).execute(null, HOY)).rejects.toThrow(
      FaltanFoliosParaEmitirException,
    );
    await expect(new EmitirVentasSinBoletaUseCase(puerto, folios([])).execute(null, HOY)).rejects.toThrow(
      'Todavía no tienes folios de boleta. Cárgalos en Configuración, pestaña SII, y vuelve a apretar Emitir.',
    );
    expect(devueltas).toEqual([]);
  });

  it('la exenta pide folios de boleta exenta, y la factura los suyos', async () => {
    const factura: VentaDetenidaSinBoleta = { ventaId: 'f', filaId: 'fila-f', tipoDocumento: 'factura', afecta: true };
    const { puerto, devueltas } = buzon([boleta(1, false), factura, boleta(2)]);

    const resultado = await new EmitirVentasSinBoletaUseCase(puerto, folios([39, 33])).execute(null, HOY);

    // La exenta se queda (no hay folios de 41); la factura y la boleta común salen.
    expect(resultado).toEqual({ emitidas: 2, sinFolios: 1 });
    expect(devueltas).toEqual(['fila-f', 'fila-2']);
  });

  it('sin nada detenido no hace nada y no reclama folios', async () => {
    const { puerto } = buzon([]);

    expect(await new EmitirVentasSinBoletaUseCase(puerto, folios([])).execute(null, HOY)).toEqual({
      emitidas: 0,
      sinFolios: 0,
    });
  });
});
