import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { DteVeredictoHandler } from './dte-veredicto.handler';
import { ComprobanteCongeladoException, ComprobanteNoEncontradoException } from '../../ventas.exceptions';

describe('DteVeredictoHandler', () => {
  let handler: DteVeredictoHandler;
  let bus: jest.Mocked<DomainEventBus>;
  let congelarComprobante: { execute: jest.Mock };
  let rechazarComprobante: { execute: jest.Mock };
  let congelarNotaCredito: { execute: jest.Mock };
  let rechazarNotaCredito: { execute: jest.Mock };
  let congelarNotaDebito: { execute: jest.Mock };
  let rechazarNotaDebito: { execute: jest.Mock };
  let volverAEsperar: { execute: jest.Mock };
  let volverAEsperarLaNota: { execute: jest.Mock };

  const veredicto = (eventName: string, tipoDte: number, documentoOrigenId = 'doc-1') => ({
    eventName,
    aggregateId: 'dte-1',
    occurredOn: new Date(),
    documentoOrigenId,
    tipoDte,
  });

  const callbackDe = (eventName: string) => {
    const call = bus.subscribe.mock.calls.find((c) => c[0] === eventName);
    return call![1];
  };

  beforeEach(() => {
    bus = { subscribe: jest.fn(), publish: jest.fn() } as any;
    congelarComprobante = { execute: jest.fn() };
    rechazarComprobante = { execute: jest.fn() };
    congelarNotaCredito = { execute: jest.fn() };
    rechazarNotaCredito = { execute: jest.fn() };
    congelarNotaDebito = { execute: jest.fn() };
    rechazarNotaDebito = { execute: jest.fn() };
    volverAEsperar = { execute: jest.fn() };
    volverAEsperarLaNota = { execute: jest.fn() };

    handler = new DteVeredictoHandler(
      bus,
      congelarComprobante as any,
      rechazarComprobante as any,
      congelarNotaCredito as any,
      rechazarNotaCredito as any,
      congelarNotaDebito as any,
      rechazarNotaDebito as any,
      volverAEsperar as never,
      undefined,
      volverAEsperarLaNota as never,
    );
    handler.onModuleInit();
  });

  it('dte.reemitido saca la venta de rechazada: si no, la respuesta del SII al reenvío se perdía', async () => {
    await callbackDe('dte.reemitido')(veredicto('dte.reemitido', 39, 'venta-1'));
    expect(volverAEsperar.execute).toHaveBeenCalledWith({ documentoId: 'venta-1' });
  });

  // S15: la nota de crédito rechazada se reintenta, no se copia. Reenviada desde
  // fiscal, la MISMA nota vuelve a esperar al SII; antes quedaba rechazada para
  // siempre aunque el SII la aceptara.
  it('dte.reemitido de una nota de crédito la saca de rechazada, y no toca ninguna venta', async () => {
    await callbackDe('dte.reemitido')(veredicto('dte.reemitido', 61, 'nc-1'));
    expect(volverAEsperarLaNota.execute).toHaveBeenCalledWith({ documentoId: 'nc-1' });
    expect(volverAEsperar.execute).not.toHaveBeenCalled();
  });

  it('dte.reemitido de una nota de débito no toca nada', async () => {
    await callbackDe('dte.reemitido')(veredicto('dte.reemitido', 56, 'nd-1'));
    expect(volverAEsperar.execute).not.toHaveBeenCalled();
    expect(volverAEsperarLaNota.execute).not.toHaveBeenCalled();
  });

  it('debe suscribirse a dte.aceptado y dte.rechazado en onModuleInit', () => {
    expect(bus.subscribe).toHaveBeenCalledWith('dte.aceptado', expect.any(Function));
    expect(bus.subscribe).toHaveBeenCalledWith('dte.rechazado', expect.any(Function));
  });

  it.each([33, 34, 39, 41])(
    'dte.aceptado con tipoDte %i congela el comprobante',
    async (tipoDte) => {
      await callbackDe('dte.aceptado')(veredicto('dte.aceptado', tipoDte, 'venta-1') as any);
      expect(congelarComprobante.execute).toHaveBeenCalledWith({ documentoId: 'venta-1' });
      expect(congelarNotaCredito.execute).not.toHaveBeenCalled();
      expect(congelarNotaDebito.execute).not.toHaveBeenCalled();
    },
  );

  it('dte.aceptado con tipoDte 61 congela la nota de crédito', async () => {
    await callbackDe('dte.aceptado')(veredicto('dte.aceptado', 61, 'nc-1') as any);
    expect(congelarNotaCredito.execute).toHaveBeenCalledWith({ documentoId: 'nc-1' });
    expect(congelarComprobante.execute).not.toHaveBeenCalled();
  });

  it('dte.aceptado con tipoDte 56 congela la nota de débito', async () => {
    await callbackDe('dte.aceptado')(veredicto('dte.aceptado', 56, 'nd-1') as any);
    expect(congelarNotaDebito.execute).toHaveBeenCalledWith({ documentoId: 'nd-1' });
    expect(congelarComprobante.execute).not.toHaveBeenCalled();
  });

  it('dte.rechazado rutea a rechazar según el tipoDte', async () => {
    const callback = callbackDe('dte.rechazado');
    await callback(veredicto('dte.rechazado', 39, 'venta-1') as any);
    await callback(veredicto('dte.rechazado', 61, 'nc-1') as any);
    await callback(veredicto('dte.rechazado', 56, 'nd-1') as any);

    expect(rechazarComprobante.execute).toHaveBeenCalledWith({ documentoId: 'venta-1' });
    expect(rechazarNotaCredito.execute).toHaveBeenCalledWith({ documentoId: 'nc-1' });
    expect(rechazarNotaDebito.execute).toHaveBeenCalledWith({ documentoId: 'nd-1' });
    expect(congelarComprobante.execute).not.toHaveBeenCalled();
  });

  it('ignora tipos DTE que no son de ventas (ej. 52 guía de despacho)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);

    await callbackDe('dte.aceptado')(veredicto('dte.aceptado', 52, 'guia-1') as any);

    expect(congelarComprobante.execute).not.toHaveBeenCalled();
    expect(congelarNotaCredito.execute).not.toHaveBeenCalled();
    expect(congelarNotaDebito.execute).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });

  describe('idempotencia (Track F6: re-entrega del mismo veredicto)', () => {
    it('un dte.aceptado repetido sobre un comprobante ya congelado NO lanza (reintento benigno)', async () => {
      congelarComprobante.execute.mockRejectedValueOnce(new ComprobanteCongeladoException('venta-1'));

      await expect(
        callbackDe('dte.aceptado')(veredicto('dte.aceptado', 39, 'venta-1') as any),
      ).resolves.toBeUndefined();
    });

    it('otras excepciones (ej. comprobante no encontrado) SÍ se propagan — no son un reintento benigno', async () => {
      congelarComprobante.execute.mockRejectedValueOnce(new ComprobanteNoEncontradoException('venta-1'));

      await expect(
        callbackDe('dte.aceptado')(veredicto('dte.aceptado', 39, 'venta-1') as any),
      ).rejects.toThrow(ComprobanteNoEncontradoException);
    });
  });

  describe('veredictos viejos que el buzón entrega tarde', () => {
    const conDocumento = (actual: { folio: number | null; estado: string } | null) => {
      const h = new DteVeredictoHandler(
        bus,
        congelarComprobante as never,
        rechazarComprobante as never,
        congelarNotaCredito as never,
        rechazarNotaCredito as never,
        congelarNotaDebito as never,
        rechazarNotaDebito as never,
        volverAEsperar as never,
        { actual: () => Promise.resolve(actual) },
      );
      bus.subscribe.mockClear();
      h.onModuleInit();
    };
    const conFolio = (eventName: string, folio: number, tipoDte = 39, origen = 'venta-1') => ({
      ...veredicto(eventName, tipoDte, origen),
      folio,
    });

    it('el rechazo de un folio que ya no es el de la venta no la vuelve a rechazar', async () => {
      conDocumento({ folio: 4590, estado: 'timbrado' });
      await callbackDe('dte.rechazado')(conFolio('dte.rechazado', 4567));
      expect(rechazarComprobante.execute).not.toHaveBeenCalled();
    });

    it('el rechazo del folio actual sí la rechaza', async () => {
      conDocumento({ folio: 4590, estado: 'rechazado' });
      await callbackDe('dte.rechazado')(conFolio('dte.rechazado', 4590));
      expect(rechazarComprobante.execute).toHaveBeenCalledWith({ documentoId: 'venta-1' });
    });

    it('un reenvío cuyo folio el SII ya rechazó no la saca de rechazada', async () => {
      conDocumento({ folio: 4590, estado: 'rechazado' });
      await callbackDe('dte.reemitido')(conFolio('dte.reemitido', 4590));
      expect(volverAEsperar.execute).not.toHaveBeenCalled();
    });

    it('el rechazo viejo de una nota de crédito ya reemitida no la vuelve a rechazar (hallazgo F5.9)', async () => {
      conDocumento({ folio: 12, estado: 'timbrado' });
      await callbackDe('dte.rechazado')(conFolio('dte.rechazado', 11, 61, 'nota-1'));
      expect(rechazarNotaCredito.execute).not.toHaveBeenCalled();
    });

    it('el rechazo del folio actual de la nota de crédito sí la rechaza', async () => {
      conDocumento({ folio: 12, estado: 'rechazado' });
      await callbackDe('dte.rechazado')(conFolio('dte.rechazado', 12, 61, 'nota-1'));
      expect(rechazarNotaCredito.execute).toHaveBeenCalledWith({ documentoId: 'nota-1' });
    });

    it('el reenvío del folio actual, todavía sin respuesta, sí la deja esperando', async () => {
      conDocumento({ folio: 4590, estado: 'timbrado' });
      await callbackDe('dte.reemitido')(conFolio('dte.reemitido', 4590));
      expect(volverAEsperar.execute).toHaveBeenCalledWith({ documentoId: 'venta-1' });
    });
  });
});
