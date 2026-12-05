import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { DteAceptado } from '../events/dte-aceptado.event';
import { DteRechazado } from '../events/dte-rechazado.event';

import { EstadoDte } from '../value-objects/estado-dte.vo';
import { Folio } from '../value-objects/folio.vo';
import { TipoDte } from '../value-objects/tipo-dte.vo';
import { TrackId } from '../value-objects/track-id.vo';
import { DocumentoTributario } from './documento-tributario.entity';
import { DteAceptadoNoSeReemiteException, TransicionDteInvalidaException } from '../../fiscal.exceptions';

const origen = () => UniqueEntityId.desde('venta-1');
const sobre = () => UniqueEntityId.desde('sobre-1');

const pendiente = (tipo: TipoDte = TipoDte.BOLETA) =>
  DocumentoTributario.crear({ tipoDte: tipo, datosOrigen: {} as any, documentoOrigenId: origen() });

const enviado = (): DocumentoTributario => {
  const dte = pendiente();
  dte.timbrar(Folio.crear(100));
  dte.registrarXmlFirmado('<xml/>');
  dte.marcarEnviado(TrackId.crear('TRK-1'), sobre());
  return dte;
};

describe('DocumentoTributario', () => {
  describe('creación (RN-01)', () => {
    it('nace pendiente, sin folio ni trackId ni eventos', () => {
      const dte = pendiente(TipoDte.FACTURA);
      expect(dte.estado.esPendiente()).toBe(true);
      expect(dte.folio).toBeNull();
      expect(dte.trackId).toBeNull();
      expect(dte.tipoDte.codigo).toBe(33);
      expect(dte.documentoOrigenId.toString()).toBe('venta-1');
      expect(dte.domainEvents).toHaveLength(0);
    });
  });

  describe('timbrar (RN-05, RN-06)', () => {
    it('desde pendiente asigna folio, registra timbradoEn y pasa a timbrado', () => {
      const dte = pendiente();
      const ahora = new Date('2026-07-14T12:00:00.000Z');
      dte.timbrar(Folio.crear(42), ahora);
      expect(dte.estado.esTimbrado()).toBe(true);
      expect(dte.folio?.valor).toBe(42);
      expect(dte.timbradoEn).toBe(ahora);
      expect(dte.domainEvents).toHaveLength(0);
    });

    it('timbrar dos veces lanza TransicionDteInvalidaException', () => {
      const dte = pendiente();
      dte.timbrar(Folio.crear(1));
      expect(() => dte.timbrar(Folio.crear(2))).toThrow(TransicionDteInvalidaException);
    });
  });

  describe('registrarXmlFirmado (Track G2)', () => {
    it('en timbrado guarda el XML sin cambiar de estado', () => {
      const dte = pendiente();
      dte.timbrar(Folio.crear(1));
      dte.registrarXmlFirmado('<xml/>');
      expect(dte.estado.esTimbrado()).toBe(true);
      expect(dte.xmlFirmado).toBe('<xml/>');
    });

    it('fuera de timbrado lanza TransicionDteInvalidaException', () => {
      expect(() => pendiente().registrarXmlFirmado('<xml/>')).toThrow(TransicionDteInvalidaException);
      expect(() => enviado().registrarXmlFirmado('<xml/>')).toThrow(TransicionDteInvalidaException);
    });
  });

  describe('marcarEnviado (RN-05, RN-03)', () => {
    it('desde timbrado con XML guarda trackId y sobreId y pasa a enviado', () => {
      const dte = pendiente();
      dte.timbrar(Folio.crear(1));
      dte.registrarXmlFirmado('<xml/>');
      dte.marcarEnviado(TrackId.crear('TRK-9'), sobre());
      expect(dte.estado.esEnviado()).toBe(true);
      expect(dte.trackId?.valor).toBe('TRK-9');
      expect(dte.sobreId?.toString()).toBe('sobre-1');
    });

    it('no se puede enviar sin timbrar (desde pendiente)', () => {
      const dte = pendiente();
      expect(() => dte.marcarEnviado(TrackId.crear('TRK-1'), sobre())).toThrow(TransicionDteInvalidaException);
    });

    it('no se puede enviar sin el XML firmado registrado', () => {
      const dte = pendiente();
      dte.timbrar(Folio.crear(1));
      expect(() => dte.marcarEnviado(TrackId.crear('TRK-1'), sobre())).toThrow(TransicionDteInvalidaException);
    });

    it('no se re-envía un enviado', () => {
      const dte = enviado();
      expect(() => dte.marcarEnviado(TrackId.crear('TRK-2'), sobre())).toThrow(TransicionDteInvalidaException);
    });
  });

  describe('cuando el SII no lo recibió (F4.5 y F4.7)', () => {
    it('cuenta los intentos fallidos, desde cero', () => {
      const dte = pendiente();
      expect(dte.intentosDeSubida).toBe(0);
      expect(dte.registrarIntentoFallido()).toBe(1);
      expect(dte.registrarIntentoFallido()).toBe(2);
    });

    it('el sobre entero rechazado lo devuelve a la cola con su folio y su XML', () => {
      const dte = enviado();
      dte.volverALaCola();
      expect(dte.estado.esTimbrado()).toBe(true);
      expect(dte.folio!.valor).toBe(100);
      expect(dte.xmlFirmado).toBe('<xml/>');
      expect(dte.trackId).toBeNull();
      expect(dte.sobreId).toBeNull();
      expect(dte.pullDomainEvents()).toEqual([]);
    });

    it('solo vuelve a la cola lo que está enviado', () => {
      const dte = pendiente();
      dte.timbrar(Folio.crear(1));
      dte.registrarXmlFirmado('<xml/>');
      expect(() => dte.volverALaCola()).toThrow(TransicionDteInvalidaException);
    });
  });

  describe('resolver (RN-05)', () => {
    it('aceptado: registra dte.aceptado sin reparos con folio y origen', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.ACEPTADO);
      expect(dte.estado.esFinal()).toBe(true);

      const eventos = dte.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as DteAceptado;
      expect(evento).toBeInstanceOf(DteAceptado);
      expect(evento.eventName).toBe('dte.aceptado');
      expect(evento.aggregateId).toBe(dte.id.toString());
      expect(evento.documentoOrigenId).toBe('venta-1');
      expect(evento.tipoDte).toBe(39);
      expect(evento.folio).toBe(100);
      expect(evento.conReparos).toBe(false);
      expect(evento.occurredOn).toBeInstanceOf(Date);
    });

    it('aceptado_con_reparos: dte.aceptado con conReparos=true', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.ACEPTADO_CON_REPAROS);
      const evento = dte.pullDomainEvents()[0] as DteAceptado;
      expect(evento).toBeInstanceOf(DteAceptado);
      expect(evento.conReparos).toBe(true);
    });

    it('rechazado: registra dte.rechazado con la glosa', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.RECHAZADO, 'Folio fuera de rango');
      expect(dte.estado.esRechazado()).toBe(true);

      const evento = dte.pullDomainEvents()[0] as DteRechazado;
      expect(evento).toBeInstanceOf(DteRechazado);
      expect(evento.eventName).toBe('dte.rechazado');
      expect(evento.folio).toBe(100);
      expect(evento.glosa).toBe('Folio fuera de rango');
    });

    it('rechazado: el motivo del SII queda guardado en el documento, y el aviso sabe de qué sobre era', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.RECHAZADO, '  RUT   receptor\r\ninválido ');
      expect(dte.motivoRechazo).toBe('RUT receptor inválido');
      const evento = dte.pullDomainEvents()[0] as DteRechazado;
      expect(evento.sobreId).toBe('sobre-1');
    });

    it('aceptado no guarda motivo', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.ACEPTADO, 'Documento aceptado');
      expect(dte.motivoRechazo).toBeNull();
    });

    it('rechazado sin glosa deja glosa null', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.RECHAZADO);
      const evento = dte.pullDomainEvents()[0] as DteRechazado;
      expect(evento.glosa).toBeNull();
    });

    it('no se resuelve sin enviar (desde timbrado)', () => {
      const dte = pendiente();
      dte.timbrar(Folio.crear(1));
      expect(() => dte.resolver(EstadoDte.ACEPTADO)).toThrow(TransicionDteInvalidaException);
    });

    it('no se resuelve a un estado no-final (timbrado)', () => {
      const dte = enviado();
      expect(() => dte.resolver(EstadoDte.TIMBRADO)).toThrow(TransicionDteInvalidaException);
      expect(dte.estado.esEnviado()).toBe(true);
    });

    it('RN-21: un rechazado no se re-resuelve (es final; se emite un DTE nuevo)', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.RECHAZADO);
      dte.pullDomainEvents();
      expect(() => dte.resolver(EstadoDte.ACEPTADO)).toThrow(TransicionDteInvalidaException);
    });
  });

  describe('rehidratación', () => {
    it('desdePersistencia restaura sin eventos y conserva el estado', () => {
      const dte = DocumentoTributario.desdePersistencia(
        {
          tipoDte: TipoDte.NOTA_CREDITO,
          datosOrigen: {} as any, documentoOrigenId: UniqueEntityId.desde('nc-7'),
          estado: EstadoDte.ACEPTADO,
          folio: Folio.crear(500),
          timbradoEn: new Date('2026-07-14T12:00:00.000Z'),
          trackId: TrackId.crear('TRK-7'),
          sobreId: UniqueEntityId.desde('sobre-7'),
          xmlFirmado: '<xml/>',
        },
        UniqueEntityId.desde('dte-7'),
      );
      expect(dte.id.toString()).toBe('dte-7');
      expect(dte.estado.esFinal()).toBe(true);
      expect(dte.folio?.valor).toBe(500);
      expect(dte.domainEvents).toHaveLength(0);
      // y sigue siendo final: no admite transición
      expect(() => dte.resolver(EstadoDte.ACEPTADO)).toThrow(TransicionDteInvalidaException);
    });
  });

  // F4.9 del ciclo fiscal del 01-12: el aceptado con reparos ya vale ante el
  // SII; reemitirlo dejaba dos documentos válidos por la misma venta.
  describe('volverATimbrar (saltar folio y reemitir)', () => {
    it('el rechazado vuelve a timbrado con el folio nuevo y devuelve el quemado', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.RECHAZADO, 'firma');
      expect(dte.volverATimbrar(Folio.crear(101), new Date()).valor).toBe(100);
      expect(dte.estado.esTimbrado()).toBe(true);
    });

    it('el aceptado con reparos NO: va con nota de crédito, y queda como estaba', () => {
      const dte = enviado();
      dte.resolver(EstadoDte.ACEPTADO_CON_REPAROS, 'reparos');
      expect(() => dte.volverATimbrar(Folio.crear(101), new Date())).toThrow(DteAceptadoNoSeReemiteException);
      expect(dte.estado.codigo).toBe('aceptado_con_reparos');
      expect(dte.folio?.valor).toBe(100);
    });
  });
});
