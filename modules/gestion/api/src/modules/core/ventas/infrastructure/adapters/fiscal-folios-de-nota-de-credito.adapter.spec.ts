import { FiscalFoliosDeNotaDeCreditoAdapter } from './fiscal-folios-de-nota-de-credito.adapter';
import { TipoDte } from '@modules/fiscal/domain/value-objects/tipo-dte.vo';

describe('FiscalFoliosDeNotaDeCreditoAdapter', () => {
  const armar = (encendida: boolean, caf: unknown) => {
    const cafs = { cafVigentePara: jest.fn(() => Promise.resolve(caf)) };
    const adapter = new FiscalFoliosDeNotaDeCreditoAdapter(
      { estaEncendida: () => Promise.resolve(encendida) },
      cafs as never,
    );
    return { adapter, cafs };
  };

  it('el negocio que emite y no tiene folios de nota de crédito: no alcanzan', async () => {
    const { adapter, cafs } = armar(true, null);
    expect(await adapter.alcanzanParaEmitir()).toBe(false);
    expect(cafs.cafVigentePara).toHaveBeenCalledWith(TipoDte.NOTA_CREDITO, expect.any(Date));
  });

  it('con un archivo de folios 61 vigente, alcanzan', async () => {
    expect(await armar(true, { id: 'caf' }).adapter.alcanzanParaEmitir()).toBe(true);
  });

  it('el negocio que no emite al SII no necesita folios', async () => {
    const { adapter, cafs } = armar(false, null);
    expect(await adapter.alcanzanParaEmitir()).toBe(true);
    expect(cafs.cafVigentePara).not.toHaveBeenCalled();
  });
});
