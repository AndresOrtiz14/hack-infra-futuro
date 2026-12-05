import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { NotaDebitoAnulada } from '../events/nota-debito-anulada.event';
import { NotaDebitoEmitida } from '../events/nota-debito-emitida.event';






import { EstadoComprobante } from '../value-objects/estado-comprobante.vo';
import { ReceptorFiscal } from '../value-objects/receptor-fiscal.vo';
import { ReferenciaComprobante } from '../snapshot-fiscal';
import { CodigoReferenciaSii } from '../value-objects/codigo-referencia-sii.vo';
import { LineaVenta } from './linea-venta.entity';
import { NotaDebito } from './nota-debito.entity';
import { LineaNoEncontradaException, MotivoVacioException, NotaDebitoNoAnulableException, ComprobanteSinLineasException, NotaDebitoNoEditableException, NumeroDocumentoInvalidoException, NotaDebitoCongeladaException, NotaDebitoNoRechazableException, NotaDebitoNoClonableException } from '../../ventas.exceptions';
import { DemasiadasLineasParaElSiiException } from '../../ventas.exceptions';

const HOY = new Date('2026-07-10T00:00:00Z');

// La ND recibe el receptor congelado y la referencia del comprobante original.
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
  NotaDebito.crear({
    comprobanteId: UniqueEntityId.desde(comprobanteId),
    motivo: 'Recargo por mora',
    fecha: HOY,
    lineas,
  });

const notaEmitida = (lineas: LineaVenta[] = [linea()], numero = 1): NotaDebito => {
  const nd = notaBorrador(lineas);
  nd.emitir(numero, RECEPTOR, REFERENCIA);
  nd.pullDomainEvents();
  return nd;
};

describe('NotaDebito', () => {
  describe('creación', () => {
    it('crea un borrador asociando el comprobante original', () => {
      const nd = notaBorrador();
      expect(nd.estado.esBorrador()).toBe(true);
      expect(nd.folio).toBeNull();
      expect(nd.comprobanteId.toString()).toBe('comprobante-1');
      expect(nd.motivo).toBe('Recargo por mora');
      expect(nd.fecha).toBe(HOY);
      expect(nd.lineas).toHaveLength(1);
    });

    it('requiere un motivo real y lo normaliza', () => {
      const datos = { comprobanteId: UniqueEntityId.desde('x'), fecha: HOY, lineas: [] };
      expect(() => NotaDebito.crear({ ...datos, motivo: '' })).toThrow(MotivoVacioException);
      expect(() => NotaDebito.crear({ ...datos, motivo: '   ' })).toThrow(MotivoVacioException);
      const nd = NotaDebito.crear({ ...datos, motivo: '  Mora mensual  ' });
      expect(nd.motivo).toBe('Mora mensual');
    });
  });

  describe('emitir', () => {
    it('asigna correlativo, pasa a emitida y registra nota-debito.emitida con referencia', () => {
      const nd = notaBorrador([linea(2, 1000)]); // total = 2380
      nd.emitir(42, RECEPTOR, REFERENCIA);
      expect(nd.estado.esEmitida()).toBe(true);
      expect(nd.correlativo).toBe(42);

      const eventos = nd.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as unknown as NotaDebitoEmitida;
      expect(evento.eventName).toBe('nota-debito.emitida');
      expect(evento.aggregateId).toBe(nd.id.toString());
      expect(evento.comprobanteId).toBe('comprobante-1');
      expect(evento.folio).toBe(42);
      expect(evento.total.pesos).toBe(2380);
      expect(evento.motivo).toBe('Recargo por mora');
      expect(evento.referencia.tipoDocumento).toBe('boleta');
      expect(evento.snapshot.receptor.esConsumidorFinal()).toBe(true);
    });

    it('lanza ComprobanteSinLineasException si no hay renglones', () => {
      const nd = notaBorrador([]);
      expect(() => nd.emitir(1, RECEPTOR, REFERENCIA)).toThrow(ComprobanteSinLineasException);
    });

    it('lanza NotaDebitoNoEditableException si no es borrador', () => {
      const nd = notaEmitida();
      expect(() => nd.emitir(2, RECEPTOR, REFERENCIA)).toThrow(NotaDebitoNoEditableException);
    });

    it('rechaza números inválidos', () => {
      const nd = notaBorrador();
      expect(() => nd.emitir(0, RECEPTOR, REFERENCIA)).toThrow(NumeroDocumentoInvalidoException);
      expect(() => nd.emitir(-1, RECEPTOR, REFERENCIA)).toThrow(NumeroDocumentoInvalidoException);
    });
  });

  describe('anular', () => {
    it('anula un borrador', () => {
      const nd = notaBorrador();
      nd.anular();
      expect(nd.estado.esAnulada()).toBe(true);
    });

    it('anula una rechazada y registra evento', () => {
      const nd = notaEmitida();
      nd.rechazar();
      nd.anular();
      expect(nd.estado.esAnulada()).toBe(true);

      const eventos = nd.pullDomainEvents();
      const evento = eventos[eventos.length - 1] as unknown as NotaDebitoAnulada;
      expect(evento.eventName).toBe('nota-debito.anulada');
      expect(evento.comprobanteId).toBe('comprobante-1');
      expect(evento.folio).toBe(1);
    });

    it('falla al anular emitida o congelada', () => {
      const nd = notaEmitida();
      expect(() => nd.anular()).toThrow(NotaDebitoNoAnulableException);
      nd.congelar(12345);
      expect(() => nd.anular()).toThrow(NotaDebitoNoAnulableException);
    });
  });

  describe('flujo fiscal', () => {
    it('puede congelar una emitida', () => {
      const nd = notaEmitida();
      nd.congelar(12345);
      expect(nd.estado.esCongelada()).toBe(true);
    });

    it('puede rechazar una emitida', () => {
      const nd = notaEmitida();
      nd.rechazar();
      expect(nd.estado.esRechazada()).toBe(true);
    });

    it('puede clonar una rechazada a un borrador nuevo', () => {
      const nd = notaEmitida();
      nd.rechazar();

      const clon = nd.clonar();
      expect(clon.estado.esBorrador()).toBe(true);
      expect(clon.folio).toBeNull();
      expect(clon.id.equals(nd.id)).toBe(false);
      expect(clon.lineas).toHaveLength(1);
      expect(clon.motivo).toBe(nd.motivo);
    });
  });

  describe('inmutabilidad estructural', () => {
    it('protege las líneas si el documento ya fue emitido', () => {
      const renglon = linea();
      const nd = notaEmitida([renglon]);
      expect(() => nd.agregarLinea(linea())).toThrow(NotaDebitoNoEditableException);
      expect(() => nd.quitarLinea(renglon.id)).toThrow(NotaDebitoNoEditableException);
      expect(() => nd.actualizarLinea(renglon.id, { cantidad: 5 })).toThrow(NotaDebitoNoEditableException);
    });

    it('permite modificar líneas en borrador', () => {
      const renglon = linea();
      const nd = notaBorrador([renglon]);
      nd.agregarLinea(linea(1, 200));
      expect(nd.lineas).toHaveLength(2);
      nd.quitarLinea(renglon.id);
      expect(nd.lineas).toHaveLength(1);
    });
  });

  describe('rehidratación', () => {
    it('restaura sin emitir eventos', () => {
      const nd = NotaDebito.desdePersistencia(
        {
          comprobanteId: UniqueEntityId.desde('comprobante-1'),
          motivo: 'Falla',
          fecha: HOY,
          lineas: [linea()],
          estado: EstadoComprobante.EMITIDA,
          correlativo: 4,
          folio: null,
          codRef: CodigoReferenciaSii.corrigeMontos(),
        },
        UniqueEntityId.desde('nd-1'),
      );
      expect(nd.domainEvents).toHaveLength(0);
      expect(nd.correlativo).toBe(4);
      expect(() => nd.emitir(5, RECEPTOR, REFERENCIA)).toThrow(NotaDebitoNoEditableException);
    });
  });

  /** F3.3 del ciclo fiscal (01-12-2026): el SII acepta hasta 60 renglones en la nota. */
  describe('la nota con más renglones de los que acepta el SII', () => {
    const renglones = (n: number) => Array.from({ length: n }, () => linea(1, 1000));

    it('no emite con 61 y dice que la divida', () => {
      const nc = notaBorrador(renglones(61));
      expect(() => nc.emitir(1, RECEPTOR, REFERENCIA)).toThrow(DemasiadasLineasParaElSiiException);
      expect(() => nc.emitir(1, RECEPTOR, REFERENCIA)).toThrow('El SII acepta hasta 60 productos por nota de débito y esta tiene 61: divídela en dos notas.');
      expect(nc.estado.esBorrador()).toBe(true);
    });

    it('emite con 60, y la de un ticket (que no va al SII) no tiene tope', () => {
      const conSesenta = notaBorrador(renglones(60));
      expect(() => conSesenta.emitir(1, RECEPTOR, REFERENCIA)).not.toThrow();
      const nc = notaBorrador(renglones(61));
      nc.emitir(1, RECEPTOR, { ...REFERENCIA, tipoDocumento: 'ticket' });
      expect(nc.estado.esEmitida()).toBe(true);
    });
  });
});
