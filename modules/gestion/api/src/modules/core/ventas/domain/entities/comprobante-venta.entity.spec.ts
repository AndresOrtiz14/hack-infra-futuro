import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Money } from '@shared/domain/value-objects/money.vo';
import { Rut } from '@shared/domain/value-objects/rut.vo';
import { TasaIva } from '@shared/domain/value-objects/tasa-iva.vo';
import { ComprobanteAnulado } from '../events/comprobante-anulado.event';
import { ComprobanteEmitido } from '../events/comprobante-emitido.event';









import { EstadoComprobante } from '../value-objects/estado-comprobante.vo';
import { TipoDocumentoVenta } from '../value-objects/tipo-documento-venta.vo';
import { ReceptorFiscal } from '../value-objects/receptor-fiscal.vo';
import { LineaVenta } from './linea-venta.entity';
import { ComprobanteVenta } from './comprobante-venta.entity';
import { LineaNoEncontradaException, NumeroDocumentoInvalidoException, ComprobanteNoAnulableException, ComprobanteSinLineasException, ComprobanteNoEditableException, ComprobanteCongeladoException, ComprobanteNoRechazableException, ComprobanteNoClonableException, ReceptorInvalidoParaFacturaException, BoletaAltoMontoRequiereReceptorException, ComprobanteNoReenviableException, ReenviosSinCambiosAgotadosException } from '../../ventas.exceptions';
import { DemasiadasLineasParaElSiiException } from '../../ventas.exceptions';


const HOY = new Date('2026-07-10T00:00:00Z');

const RECEPTOR_CF = ReceptorFiscal.consumidorFinal();
const RECEPTOR_REAL = ReceptorFiscal.crear({
  rut: Rut.crear('11111111-1'),
  razonSocial: 'Acme SpA',
  giro: 'Servicios',
  direccion: 'Calle 1',
  comuna: 'Santiago',
});

const linea = (cantidad = 2, precio = 1000, tasa: TasaIva = TasaIva.IVA_19) =>
  LineaVenta.crear({
    descripcion: 'Palta Hass',
    cantidad,
    precioUnitario: Money.desdePesos(precio),
    tasaIva: tasa,
  });

const comprobanteBorrador = (lineas: LineaVenta[] = [linea()]) =>
  ComprobanteVenta.crear({
    tipoDocumento: TipoDocumentoVenta.BOLETA,
    clienteId: UniqueEntityId.desde('cliente-1'),
    fecha: HOY,
    lineas,
  });

const facturaBorrador = (lineas: LineaVenta[] = [linea()]) =>
  ComprobanteVenta.crear({
    tipoDocumento: TipoDocumentoVenta.FACTURA,
    clienteId: UniqueEntityId.desde('cliente-1'),
    fecha: HOY,
    lineas,
  });

const comprobanteEmitido = (lineas: LineaVenta[] = [linea()], numero = 1): ComprobanteVenta => {
  const comprobante = comprobanteBorrador(lineas);
  comprobante.emitir(numero, RECEPTOR_CF, HOY);
  comprobante.pullDomainEvents();
  return comprobante;
};

describe('ComprobanteVenta', () => {
  describe('creación', () => {
    it('crea un borrador sin número y sin eventos', () => {
      const comprobante = comprobanteBorrador();
      expect(comprobante.estado.esBorrador()).toBe(true);
      expect(comprobante.folio).toBeNull();
      expect(comprobante.tipoDocumento.esBoleta()).toBe(true);
      expect(comprobante.clienteId.toString()).toBe('cliente-1');
      expect(comprobante.fecha).toBe(HOY);
      expect(comprobante.lineas).toHaveLength(1);
      expect(comprobante.domainEvents).toHaveLength(0);
    });

    it('crea un borrador sin líneas', () => {
      const comprobante = comprobanteBorrador([]);
      expect(comprobante.lineas).toHaveLength(0);
      expect(comprobante.totales().total.esCero()).toBe(true);
    });
  });

  describe('manejo de líneas en borrador', () => {
    it('agrega líneas', () => {
      const comprobante = comprobanteBorrador([]);
      comprobante.agregarLinea(linea());
      comprobante.agregarLinea(linea(1, 500, TasaIva.EXENTO));
      expect(comprobante.lineas).toHaveLength(2);
    });

    it('quita una línea por id', () => {
      const primero = linea();
      const segundo = linea(1, 500);
      const comprobante = comprobanteBorrador([primero, segundo]);
      comprobante.quitarLinea(primero.id);
      expect(comprobante.lineas).toHaveLength(1);
      expect(comprobante.lineas[0].equals(segundo)).toBe(true);
    });

    it('actualiza una línea por id y los totales lo reflejan', () => {
      const renglon = linea(2, 1000);
      const comprobante = comprobanteBorrador([renglon]);
      comprobante.actualizarLinea(renglon.id, { cantidad: 3 });
      expect(comprobante.totales().netoGravado.pesos).toBe(3000);
    });

    it('quitar o actualizar una línea ajena lanza LineaNoEncontradaException', () => {
      const comprobante = comprobanteBorrador();
      const idAjeno = UniqueEntityId.crear();
      expect(() => comprobante.quitarLinea(idAjeno)).toThrow(LineaNoEncontradaException);
      expect(() => comprobante.actualizarLinea(idAjeno, { cantidad: 1 })).toThrow(LineaNoEncontradaException);
    });
  });

  describe('RN-06: documento NO borrador es INMUTABLE', () => {
    it('modificar líneas sobre una emitida lanza ComprobanteNoEditableException', () => {
      const comprobante = comprobanteEmitido();
      expect(() => comprobante.agregarLinea(linea())).toThrow(ComprobanteNoEditableException);
    });
  });

  describe('emitir', () => {
    it('asigna número, pasa a emitida y registra comprobante.emitido con snapshot fiscal', () => {
      const comprobante = comprobanteBorrador([linea(2, 1000), linea(1, 500, TasaIva.EXENTO)]);
      comprobante.emitir(42, RECEPTOR_CF, HOY);
      expect(comprobante.estado.esEmitida()).toBe(true);
      expect(comprobante.correlativo).toBe(42);

      const eventos = comprobante.pullDomainEvents();
      expect(eventos).toHaveLength(1);
      const evento = eventos[0] as ComprobanteEmitido;
      expect(evento.eventName).toBe('comprobante.emitido');
      expect(evento.aggregateId).toBe(comprobante.id.toString());
      expect(evento.folio).toBe(42);
      expect(evento.total.pesos).toBe(2880);

      // Snapshot fiscal completo para que `fiscal` arme el DTE
      expect(evento.snapshot.fechaEmision).toBe(HOY);
      expect(evento.snapshot.afecto).toBe(true); // hay una línea gravada
      expect(evento.snapshot.receptor.esConsumidorFinal()).toBe(true);
      expect(evento.snapshot.totales.total.pesos).toBe(2880);
      expect(evento.snapshot.lineas).toHaveLength(2);
      expect(evento.snapshot.lineas[0].numeroLinea).toBe(1);
      expect(evento.snapshot.lineas[0].montoLinea.pesos).toBe(2000);
      expect(evento.snapshot.lineas[1].numeroLinea).toBe(2);
      expect(evento.snapshot.lineas[1].exenta).toBe(true);
    });

    it('emitir sin líneas lanza ComprobanteSinLineasException', () => {
      const comprobante = comprobanteBorrador([]);
      expect(() => comprobante.emitir(1, RECEPTOR_CF, HOY)).toThrow(ComprobanteSinLineasException);
    });

    it('una boleta emite con consumidor final y lo congela', () => {
      const comprobante = comprobanteBorrador([linea()]);
      comprobante.emitir(1, RECEPTOR_CF, HOY);
      expect(comprobante.receptor!.esConsumidorFinal()).toBe(true);
    });

    it('una factura con consumidor final lanza ReceptorInvalidoParaFacturaException', () => {
      const factura = facturaBorrador();
      expect(() => factura.emitir(1, RECEPTOR_CF, HOY)).toThrow(ReceptorInvalidoParaFacturaException);
    });

    it('una factura emite con receptor real y congela sus datos en el snapshot', () => {
      const factura = facturaBorrador([linea()]);
      factura.emitir(1, RECEPTOR_REAL, HOY);
      expect(factura.estado.esEmitida()).toBe(true);
      const evento = factura.pullDomainEvents()[0] as ComprobanteEmitido;
      expect(evento.snapshot.receptor.razonSocial).toBe('Acme SpA');
      expect(evento.snapshot.receptor.rut.valor).toBe('11111111-1');
    });

    it('afecto=false cuando todas las líneas son exentas (⇒ fiscal elige 34/41)', () => {
      const comprobante = comprobanteBorrador([linea(1, 500, TasaIva.EXENTO)]);
      comprobante.emitir(1, RECEPTOR_CF, HOY);
      const evento = comprobante.pullDomainEvents()[0] as ComprobanteEmitido;
      expect(evento.snapshot.afecto).toBe(false);
    });
  });

  /**
   * F3.3 del ciclo fiscal (01-12-2026): el SII acepta hasta 60 renglones en
   * una factura (DTE_v10.xsd); la boleta, 1.000. Con 61 la factura salía, el
   * SII la rechazaba y el folio quedaba gastado.
   */
  describe('la factura con más renglones de los que acepta el SII', () => {
    const renglones = (n: number) => Array.from({ length: n }, () => linea(1, 1000));

    it('no emite una factura de 61 renglones, sin tomar el correlativo, y dice que la divida', () => {
      const factura = facturaBorrador(renglones(61));

      expect(() => factura.emitir(1, RECEPTOR_REAL, HOY)).toThrow(DemasiadasLineasParaElSiiException);
      expect(() => factura.emitir(1, RECEPTOR_REAL, HOY)).toThrow(
        'El SII acepta hasta 60 productos por factura y esta tiene 61: divídela en dos ventas.',
      );
      expect(factura.estado.esBorrador()).toBe(true);
      expect(factura.correlativo).toBeNull();
    });

    it('emite la de 60, y la boleta de 61 sigue saliendo', () => {
      const factura = facturaBorrador(renglones(60));
      factura.emitir(1, RECEPTOR_REAL, HOY);
      expect(factura.estado.esEmitida()).toBe(true);

      const boleta = comprobanteBorrador(renglones(61));
      boleta.emitir(2, RECEPTOR_CF, HOY);
      expect(boleta.estado.esEmitida()).toBe(true);
    });
  });

  describe('Resolución Ex. SII N°44/2025: boleta de monto alto exige receptor identificado', () => {
    // Línea exenta ⇒ total == precio, sin redondeos de IVA que compliquen el cálculo del umbral.
    const lineaPorMonto = (montoPesos: number) => linea(1, montoPesos, TasaIva.EXENTO);

    it('boleta bajo el umbral con consumidor final emite normalmente', () => {
      const comprobante = comprobanteBorrador([lineaPorMonto(5_000_000)]);
      expect(() => comprobante.emitir(1, RECEPTOR_CF, HOY, 5_100_000)).not.toThrow();
      expect(comprobante.estado.esEmitida()).toBe(true);
    });

    it('boleta sobre el umbral a consumidor final lanza BoletaAltoMontoRequiereReceptorException', () => {
      const comprobante = comprobanteBorrador([lineaPorMonto(6_000_000)]);
      expect(() => comprobante.emitir(1, RECEPTOR_CF, HOY, 5_100_000)).toThrow(
        BoletaAltoMontoRequiereReceptorException,
      );
    });

    it('boleta sobre el umbral con receptor sin razón social (aunque no sea el RUT genérico) también se rechaza', () => {
      const comprobante = comprobanteBorrador([lineaPorMonto(6_000_000)]);
      const receptorSinRazonSocial = ReceptorFiscal.crear({ rut: Rut.crear('11111111-1') });
      expect(() => comprobante.emitir(1, receptorSinRazonSocial, HOY, 5_100_000)).toThrow(
        BoletaAltoMontoRequiereReceptorException,
      );
    });

    it('boleta sobre el umbral con receptor identificado (RUT y razón social reales) emite normalmente', () => {
      const comprobante = comprobanteBorrador([lineaPorMonto(6_000_000)]);
      comprobante.emitir(1, RECEPTOR_REAL, HOY, 5_100_000);
      expect(comprobante.estado.esEmitida()).toBe(true);
      const evento = comprobante.pullDomainEvents()[0] as ComprobanteEmitido;
      expect(evento.snapshot.receptor.razonSocial).toBe('Acme SpA');
    });

    it('no aplica a factura: ya exige receptor real por otra vía y no lanza esta excepción', () => {
      const factura = facturaBorrador([lineaPorMonto(6_000_000)]);
      expect(() => factura.emitir(1, RECEPTOR_REAL, HOY, 5_100_000)).not.toThrow();
    });

    it('usa el umbral por defecto cuando no se pasa explícitamente', () => {
      const comprobante = comprobanteBorrador([lineaPorMonto(10_000_000)]);
      expect(() => comprobante.emitir(1, RECEPTOR_CF, HOY)).toThrow(BoletaAltoMontoRequiereReceptorException);
    });
  });

  describe('congelar y rechazar (Flujo SII)', () => {
    it('puede congelar un comprobante emitido', () => {
      const comprobante = comprobanteEmitido();
      comprobante.congelar(12345);
      expect(comprobante.estado.esCongelada()).toBe(true);
    });

    it('congelar algo no emitido falla', () => {
      const comprobante = comprobanteBorrador();
      expect(() => comprobante.congelar(12345)).toThrow(ComprobanteCongeladoException);
    });

    it('puede rechazar un comprobante emitido', () => {
      const comprobante = comprobanteEmitido();
      comprobante.rechazar();
      expect(comprobante.estado.esRechazada()).toBe(true);
    });

    it('rechazar algo no emitido falla', () => {
      const comprobante = comprobanteBorrador();
      expect(() => comprobante.rechazar()).toThrow(ComprobanteNoRechazableException);
    });
  });

  describe('clonar', () => {
    it('permite clonar un comprobante rechazado devolviendo un borrador idéntico sin metadatos previos', () => {
      const comprobante = comprobanteEmitido();
      comprobante.rechazar();
      
      const clon = comprobante.clonar();
      
      expect(clon.estado.esBorrador()).toBe(true);
      expect(clon.folio).toBeNull();
      expect(clon.id.equals(comprobante.id)).toBe(false); // ID distinto
      expect(clon.lineas).toHaveLength(1);
      expect(clon.lineas[0].id.equals(comprobante.lineas[0].id)).toBe(false); // ID interno de la línea es distinto
      expect(clon.lineas[0].cantidad).toBe(comprobante.lineas[0].cantidad);
    });

    /** F3.7 del ciclo fiscal (01-12-2026): la copia cobraba distinto que la original. */
    it('la copia cobra lo mismo: 3 a $1.990 siguen siendo $5.970, con su rebaja, su redondeo y su unidad', () => {
      const conBruto = LineaVenta.crear({
        descripcion: 'Palta Hass',
        cantidad: 3,
        unidadMedida: 'kg',
        precioUnitario: Money.desdePesos(1672),
        precioUnitarioBruto: Money.desdePesos(1990),
        tasaIva: TasaIva.IVA_19,
      });
      const conRebaja = LineaVenta.crear({
        descripcion: 'Six-pack',
        cantidad: 6,
        precioUnitario: Money.desdePesos(839),
        precioUnitarioBruto: Money.desdePesos(999),
        descuento: Money.desdePesos(504),
        redondeo: Money.desdePesos(4),
        tasaIva: TasaIva.IVA_19,
      });
      const original = comprobanteEmitido([conBruto]);
      original.rechazar();
      expect(original.totales().total.pesos).toBe(5970);

      const clon = original.clonar();

      expect(clon.totales().total.pesos).toBe(5970);
      expect(clon.lineas[0].precioUnitarioBruto?.pesos).toBe(1990);
      expect(clon.lineas[0].unidadMedida).toBe('kg');

      const otra = comprobanteEmitido([conRebaja]);
      otra.rechazar();
      const copia = otra.clonar();
      expect(copia.totales().total.pesos).toBe(otra.totales().total.pesos);
      expect(copia.lineas[0].descuento.pesos).toBe(504);
      expect(copia.lineas[0].redondeo.pesos).toBe(4);
    });

    it('clonar algo no rechazado falla', () => {
      const comprobante = comprobanteEmitido();
      expect(() => comprobante.clonar()).toThrow(ComprobanteNoClonableException);
    });
  });

  describe('anular', () => {
    it('anula un borrador', () => {
      const comprobante = comprobanteBorrador();
      comprobante.anular();
      expect(comprobante.estado.esAnulada()).toBe(true);
    });

    it('anula un comprobante rechazado', () => {
      const comprobante = comprobanteEmitido();
      comprobante.rechazar();
      comprobante.anular();
      expect(comprobante.estado.esAnulada()).toBe(true);
    });

    it('la rechazada que se anula avisa cómo se devuelve la plata y cuánto; el borrador no', () => {
      const rechazada = comprobanteEmitido([linea(2, 1000)], 9);
      rechazada.rechazar();
      rechazada.anular('efectivo');
      const [evento] = rechazada.pullDomainEvents() as ComprobanteAnulado[];
      expect(evento).toMatchObject({ folio: 9, formaDevolucion: 'efectivo', total: rechazada.totales().total.pesos });
      expect(evento.total).toBeGreaterThan(0);

      const borrador = comprobanteBorrador();
      borrador.anular('efectivo');
      expect(borrador.pullDomainEvents()[0]).toMatchObject({ formaDevolucion: null, total: 0 });
    });

    it('no anula una emitida', () => {
      const comprobante = comprobanteEmitido();
      expect(() => comprobante.anular()).toThrow(ComprobanteNoAnulableException);
    });
  });

  describe('volver a mandar al SII (punto 2: boleta rechazada)', () => {
    const rechazada = (): ComprobanteVenta => {
      const comprobante = comprobanteEmitido();
      comprobante.rechazar();
      return comprobante;
    };
    const juana = ReceptorFiscal.crear({ rut: Rut.crear('12345678-5'), razonSocial: 'Juana Pérez' });

    it('sin cambios: vuelve a esperar al SII y avisa con comprobante.reenviado, NUNCA con comprobante.emitido', () => {
      const comprobante = rechazada();

      expect(comprobante.reenviar(null)).toEqual({ conCambios: false });

      expect(comprobante.estado.esEmitida()).toBe(true);
      expect(comprobante.reenviosSinCambios).toBe(1);
      const eventos = comprobante.pullDomainEvents();
      // Si fuera comprobante.emitido, inventario descontaría el stock otra vez
      // y tesorería volvería a cargarle la venta al cliente.
      expect(eventos.map((e) => e.eventName)).toEqual(['comprobante.reenviado']);
      expect(eventos[0]).toMatchObject({ folio: 1, conCambios: false });
    });

    it('con los datos del cliente corregidos: la venta guarda el receptor nuevo y no gasta intento sin cambios', () => {
      const comprobante = rechazada();

      expect(comprobante.reenviar(juana)).toEqual({ conCambios: true });

      expect(comprobante.receptor?.rut.valor).toBe('12345678-5');
      expect(comprobante.reenviosSinCambios).toBe(0);
    });

    it('mandar el mismo cliente que ya tenía cuenta como sin cambios', () => {
      const comprobante = rechazada();
      expect(comprobante.reenviar(ReceptorFiscal.consumidorFinal())).toEqual({ conCambios: false });
    });

    it('sin cambios, hasta dos veces: la tercera pide corregir o anular, y corregido sí sale', () => {
      const comprobante = rechazada();
      comprobante.reenviar(null);
      comprobante.rechazar();
      comprobante.reenviar(null);
      comprobante.rechazar();

      expect(() => comprobante.reenviar(null)).toThrow(ReenviosSinCambiosAgotadosException);
      expect(comprobante.estado.esRechazada()).toBe(true);
      expect(comprobante.reenviar(juana)).toEqual({ conCambios: true });
    });

    it('solo una rechazada se vuelve a mandar', () => {
      expect(() => comprobanteEmitido().reenviar(null)).toThrow(ComprobanteNoReenviableException);
      expect(() => comprobanteBorrador().reenviar(null)).toThrow(ComprobanteNoReenviableException);
    });

    it('el cliente corregido cumple las mismas reglas que al emitir: una factura sin giro no sale', () => {
      const factura = facturaBorrador();
      factura.emitir(1, RECEPTOR_REAL, HOY);
      factura.rechazar();
      const sinGiro = ReceptorFiscal.crear({ rut: Rut.crear('12345678-5'), razonSocial: 'Juana Pérez' });

      expect(() => factura.reenviar(sinGiro)).toThrow(ReceptorInvalidoParaFacturaException);
      expect(factura.estado.esRechazada()).toBe(true);
    });

    it('la respuesta del SII al reenvío no se pierde: la venta que volvió a esperar se congela con el folio nuevo', () => {
      const comprobante = rechazada();

      expect(comprobante.volverAEsperarAlSii()).toBe(true);
      comprobante.congelar(4590);

      expect(comprobante.estado.esCongelada()).toBe(true);
      expect(comprobante.folio).toBe(4590);
    });

    it('volver a esperar no toca a la que ya está esperando (se reenvió desde Mis ventas)', () => {
      const comprobante = rechazada();
      comprobante.reenviar(null);
      expect(comprobante.volverAEsperarAlSii()).toBe(false);
      expect(comprobante.estado.esEmitida()).toBe(true);
    });
  });
});
