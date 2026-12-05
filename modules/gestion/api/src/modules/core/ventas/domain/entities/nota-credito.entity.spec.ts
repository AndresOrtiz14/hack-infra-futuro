import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { DemasiadasLineasParaElSiiException } from '../../ventas.exceptions';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { NotaCreditoAnulada } from '../events/nota-credito-anulada.event';
import { NotaCreditoEmitida } from '../events/nota-credito-emitida.event';







import { EstadoComprobante } from '../value-objects/estado-comprobante.vo';
import { ReceptorFiscal } from '../value-objects/receptor-fiscal.vo';
import { ReferenciaComprobante } from '../snapshot-fiscal';
import { CodigoReferenciaSii } from '../value-objects/codigo-referencia-sii.vo';
import { LineaVenta } from './linea-venta.entity';
import { NotaCredito } from './nota-credito.entity';
import { LineaNoEncontradaException, MotivoVacioException, NotaCreditoExcedeComprobanteException, NotaCreditoNoAnulableException, ComprobanteSinLineasException, NotaCreditoNoEditableException, NumeroDocumentoInvalidoException, NotaCreditoCongeladaException, NotaCreditoNoRechazableException, NotaCreditoNoClonableException, NotaCreditoRechazadaNoSeCopiaException } from '../../ventas.exceptions';

const HOY = new Date('2026-07-10T00:00:00Z');

// La NC recibe el receptor congelado y la referencia del comprobante original.
const RECEPTOR = ReceptorFiscal.consumidorFinal();
const REFERENCIA: ReferenciaComprobante = { tipoDocumento: 'boleta', folioOriginal: 10, fecha: HOY, codRef: CodigoReferenciaSii.corrigeMontos().valor };

const linea = (cantidad = 2, precio = 1000, tasa: TasaIva = TasaIva.IVA_19) =>
  LineaVenta.crear({
    descripcion: 'Palta Hass',
    cantidad,
    precioUnitario: Money.desdePesos(precio),
    tasaIva: tasa,
  });

const notaBorrador = (lineas: LineaVenta[] = [linea()], comprobanteId = 'comprobante-1') =>
  NotaCredito.crear({
    comprobanteId: UniqueEntityId.desde(comprobanteId),
    motivo: 'Devolución de mercadería',
    fecha: HOY,
    lineas,
  });

const notaEmitida = (
  lineas: LineaVenta[] = [linea()],
  numero = 1,
  totalOriginal = Money.desdePesos(10000),
  yaAcreditado = Money.cero(),
): NotaCredito => {
  const nc = notaBorrador(lineas);
  nc.emitir(numero, totalOriginal, yaAcreditado, RECEPTOR, REFERENCIA);
  nc.pullDomainEvents();
  return nc;
};

describe('NotaCredito', () => {
  describe('creación', () => {
    it('crea un borrador asociando el comprobante original', () => {
      const nc = notaBorrador();
      expect(nc.estado.esBorrador()).toBe(true);
      expect(nc.folio).toBeNull();
      expect(nc.comprobanteId.toString()).toBe('comprobante-1');
      expect(nc.motivo).toBe('Devolución de mercadería');
      expect(nc.fecha).toBe(HOY);
      expect(nc.lineas).toHaveLength(1);
    });

    it('RN-11: requiere un motivo real y lo normaliza', () => {
      const datos = { comprobanteId: UniqueEntityId.desde('x'), fecha: HOY, lineas: [] };
      expect(() => NotaCredito.crear({ ...datos, motivo: '' })).toThrow(MotivoVacioException);
      expect(() => NotaCredito.crear({ ...datos, motivo: '   ' })).toThrow(MotivoVacioException);
      const nc = NotaCredito.crear({ ...datos, motivo: '  Error en precio  ' });
      expect(nc.motivo).toBe('Error en precio');
    });

    it("acepta devolver a la tarjeta y lo avisa en el evento, para que tesorería no saque billetes del cajón", () => {
      const nc = NotaCredito.crear({
        comprobanteId: UniqueEntityId.desde('comprobante-1'),
        motivo: 'Devolución de una venta con débito',
        fecha: HOY,
        lineas: [linea()],
        formaDevolucion: 'tarjeta',
      });
      expect(nc.formaDevolucion).toBe('tarjeta');

      nc.emitir(1, Money.desdePesos(10000), Money.cero(), RECEPTOR, REFERENCIA);

      const evento = nc.pullDomainEvents()[0] as unknown as NotaCreditoEmitida;
      expect(evento.formaDevolucion).toBe('tarjeta');
    });
  });

  describe('RN-12: tope máximo al emitir', () => {
    const diezMil = Money.desdePesos(10000);

    it('emite si devuelve exactamente lo que falta por acreditar (tope)', () => {
      const nc = notaBorrador([linea(1, 5000)]); // total NC = 5.950
      nc.emitir(1, diezMil, Money.desdePesos(4050), RECEPTOR, REFERENCIA); // 5.950 + 4.050 = 10.000
      expect(nc.estado.esEmitida()).toBe(true);
    });

    it('falla si excede el total original (considerando lo ya acreditado)', () => {
      const nc = notaBorrador([linea(1, 5000)]); // NC de 5.950 con IVA
      expect(() => nc.emitir(1, diezMil, Money.desdePesos(4051), RECEPTOR, REFERENCIA)).toThrow(
        NotaCreditoExcedeComprobanteException,
      );
    });

    it('falla si excede el total original desde cero (primera NC de la venta)', () => {
      const nc = notaBorrador([linea(1, 10000)]); // NC de 11.900 con IVA
      expect(() => nc.emitir(1, diezMil, Money.cero(), RECEPTOR, REFERENCIA)).toThrow(
        NotaCreditoExcedeComprobanteException,
      );
    });
  });

  describe('emitir', () => {
    it('asigna correlativo, pasa a emitida y registra nota-credito.emitida con referencia', () => {
      const nc = notaBorrador([linea(2, 1000)]);
      nc.emitir(42, Money.desdePesos(10000), Money.cero(), RECEPTOR, REFERENCIA);
      expect(nc.estado.esEmitida()).toBe(true);
      expect(nc.correlativo).toBe(42);

      const eventos = nc.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as unknown as NotaCreditoEmitida;
      expect(evento.eventName).toBe('nota-credito.emitida');
      expect(evento.aggregateId).toBe(nc.id.toString());
      expect(evento.comprobanteId).toBe('comprobante-1');
      expect(evento.folio).toBe(42);
      expect(evento.total.pesos).toBe(2380);
      expect(evento.motivo).toBe('Devolución de mercadería');
      expect(evento.referencia.tipoDocumento).toBe('boleta');
      expect(evento.referencia.folioOriginal).toBe(10);
      expect(evento.snapshot.receptor.esConsumidorFinal()).toBe(true);
    });

    it('lanza ComprobanteSinLineasException si no hay renglones', () => {
      const nc = notaBorrador([]);
      expect(() => nc.emitir(1, Money.desdePesos(100), Money.cero(), RECEPTOR, REFERENCIA)).toThrow(
        ComprobanteSinLineasException,
      );
    });

    it('lanza NotaCreditoNoEditableException si no es borrador', () => {
      const nc = notaEmitida();
      expect(() => nc.emitir(2, Money.desdePesos(10000), Money.cero(), RECEPTOR, REFERENCIA)).toThrow(
        NotaCreditoNoEditableException,
      );
    });

    it('rechaza números inválidos', () => {
      const nc = notaBorrador();
      expect(() => nc.emitir(0, Money.desdePesos(10000), Money.cero(), RECEPTOR, REFERENCIA)).toThrow(
        NumeroDocumentoInvalidoException,
      );
      expect(() => nc.emitir(-1, Money.desdePesos(10000), Money.cero(), RECEPTOR, REFERENCIA)).toThrow(
        NumeroDocumentoInvalidoException,
      );
    });
  });

  describe('anular', () => {
    it('anula un borrador', () => {
      const nc = notaBorrador();
      nc.anular();
      expect(nc.estado.esAnulada()).toBe(true);
    });

    it('anula una rechazada y registra evento', () => {
      const nc = notaEmitida();
      nc.rechazar();
      nc.anular();
      expect(nc.estado.esAnulada()).toBe(true);

      const eventos = nc.pullDomainEvents();
      const evento = eventos[eventos.length - 1] as unknown as NotaCreditoAnulada;
      expect(evento.eventName).toBe('nota-credito.anulada');
      expect(evento.comprobanteId).toBe('comprobante-1');
      expect(evento.folio).toBe(1);
    });

    it('falla al anular emitida o congelada', () => {
      const nc = notaEmitida();
      expect(() => nc.anular()).toThrow(NotaCreditoNoAnulableException);
      nc.congelar(12345);
      expect(() => nc.anular()).toThrow(NotaCreditoNoAnulableException);
    });
  });

  describe('flujo fiscal', () => {
    it('puede congelar una emitida', () => {
      const nc = notaEmitida();
      nc.congelar(12345);
      expect(nc.estado.esCongelada()).toBe(true);
    });

    it('puede rechazar una emitida', () => {
      const nc = notaEmitida();
      nc.rechazar();
      expect(nc.estado.esRechazada()).toBe(true);
    });

    // S15 y #2 (auditoría del 12-11): la copia de una rechazada devolvía la
    // plata y la mercadería otra vez, y además "a favor".
    it('una rechazada no se copia: ya devolvió la plata y la mercadería', () => {
      const nc = notaEmitida();
      nc.rechazar();

      expect(() => nc.clonar()).toThrow(NotaCreditoRechazadaNoSeCopiaException);
    });

    it('la rechazada vuelve a esperar al SII, la misma nota, cuando se reenvía', () => {
      const nc = notaEmitida();
      nc.rechazar();

      expect(nc.volverAEsperarAlSii()).toBe(true);
      expect(nc.estado.esEmitida()).toBe(true);
      expect(nc.volverAEsperarAlSii()).toBe(false);
    });

    it('la que se emitió alguna vez ya devolvió, aunque después la rechacen; el borrador no', () => {
      const rechazada = notaEmitida();
      rechazada.rechazar();
      expect(rechazada.yaDevolvio()).toBe(true);
      expect(notaBorrador([linea()]).yaDevolvio()).toBe(false);
    });
  });

  describe('RN-06: inmutabilidad de la estructura', () => {
    it('protege las líneas si el documento ya fue emitido', () => {
      const renglon = linea();
      const nc = notaEmitida([renglon]);
      expect(() => nc.agregarLinea(linea())).toThrow(NotaCreditoNoEditableException);
      expect(() => nc.quitarLinea(renglon.id)).toThrow(NotaCreditoNoEditableException);
      expect(() => nc.actualizarLinea(renglon.id, { cantidad: 5 })).toThrow(NotaCreditoNoEditableException);
    });

    it('permite modificar líneas en borrador', () => {
      const renglon = linea();
      const nc = notaBorrador([renglon]);
      nc.agregarLinea(linea(1, 200));
      expect(nc.lineas).toHaveLength(2);
      nc.quitarLinea(renglon.id);
      expect(nc.lineas).toHaveLength(1);
      expect(() => nc.quitarLinea(UniqueEntityId.crear())).toThrow(LineaNoEncontradaException);
    });
  });

  describe('rehidratación', () => {
    it('restaura sin emitir eventos', () => {
      const nc = NotaCredito.desdePersistencia(
        {
          comprobanteId: UniqueEntityId.desde('comprobante-1'),
          motivo: 'Falla',
          fecha: HOY,
          formaDevolucion: 'a_favor',
          lineas: [linea()],
          estado: EstadoComprobante.EMITIDA,
          correlativo: null,
          folio: 4,
          codRef: CodigoReferenciaSii.corrigeMontos(),
        },
        UniqueEntityId.desde('nc-1'),
      );
      expect(nc.domainEvents).toHaveLength(0);
      expect(nc.folio).toBe(4);
      expect(() => nc.emitir(5, Money.cero(), Money.cero(), RECEPTOR, REFERENCIA)).toThrow(
        NotaCreditoNoEditableException,
      );
    });
  });

  /** F3.3 del ciclo fiscal (01-12-2026): el SII acepta hasta 60 renglones en la nota. */
  describe('la nota con más renglones de los que acepta el SII', () => {
    const renglones = (n: number) => Array.from({ length: n }, () => linea(1, 1000));

    it('no emite con 61 y dice que la divida', () => {
      const nc = notaBorrador(renglones(61));
      expect(() => nc.emitir(1, Money.desdePesos(1_000_000), Money.cero(), RECEPTOR, REFERENCIA)).toThrow(DemasiadasLineasParaElSiiException);
      expect(() => nc.emitir(1, Money.desdePesos(1_000_000), Money.cero(), RECEPTOR, REFERENCIA)).toThrow('El SII acepta hasta 60 productos por nota de crédito y esta tiene 61: divídela en dos notas.');
      expect(nc.estado.esBorrador()).toBe(true);
    });

    it('emite con 60, y la de un ticket (que no va al SII) no tiene tope', () => {
      const conSesenta = notaBorrador(renglones(60));
      expect(() => conSesenta.emitir(1, Money.desdePesos(1_000_000), Money.cero(), RECEPTOR, REFERENCIA)).not.toThrow();
      const nc = notaBorrador(renglones(61));
      nc.emitir(1, Money.desdePesos(1_000_000), Money.cero(), RECEPTOR, { ...REFERENCIA, tipoDocumento: 'ticket' });
      expect(nc.estado.esEmitida()).toBe(true);
    });
  });
});
