import { mapearPayloadGenerarDte } from './simple-api-payload.mapper';
import { TipoDte } from '../../domain/value-objects/tipo-dte.vo';
import { Folio } from '../../domain/value-objects/folio.vo';

describe('simple-api-payload.mapper', () => {
  const firma = {
    rutTitular: '11111111-1',
    password: 'password',
    pfx: Buffer.from('pfx'),
  };

  const emisorMock = {
    rut: '76192083-9',
    razonSocial: 'Mi Empresa',
    giro: 'Ventas',
    actividadEconomica: [12345],
    direccionOrigen: 'Alameda 123',
    comunaOrigen: 'Santiago',
    fechaResolucion: '2020-01-01',
    numeroResolucion: 0,
    codigoSucursalSii: null,
  };

  const receptorMock = {
    rut: '22222222-2',
    razonSocial: 'Receptor SA',
    giro: 'Compras',
    direccion: 'Apoquindo 444',
    comuna: 'Las Condes',
    ciudad: 'Santiago',
  };

  const baseDatos = {
    fechaEmision: new Date('2026-07-13T12:00:00Z'),
    emisor: emisorMock,
    receptor: receptorMock,
    totales: { total: 1190, neto: 1000, iva: 190, exento: 0 },
    detalles: [
      {
        numeroLinea: 1,
        nombre: 'Producto',
        cantidad: 1,
        unidadMedida: 'UNID',
        precioUnitario: 1000,
        monto: 1000,
        exenta: false,
      },
    ],
    formaPago: 1,
    referencia: null,
  };

  it('debe mapear correctamente una factura (33)', () => {
    const payload = mapearPayloadGenerarDte(
      baseDatos,
      TipoDte.desdeCodigo(33),
      Folio.crear(10),
      firma
    );

    const doc = payload.Documento;
    expect(doc.Encabezado.IdentificacionDTE.TipoDTE).toBe(33);
    expect(doc.Encabezado.IdentificacionDTE.Folio).toBe(10);
    expect(doc.Encabezado.IdentificacionDTE.FormaPago).toBe(1);

    expect(doc.Encabezado.Emisor.RazonSocial).toBe('Mi Empresa');
    expect(doc.Encabezado.Emisor.Giro).toBe('Ventas');

    expect(doc.Encabezado.Receptor.RazonSocial).toBe('Receptor SA');
    expect(doc.Encabezado.Receptor.Giro).toBe('Compras');
    expect(doc.Encabezado.Receptor.Direccion).toBe('Apoquindo 444');

    expect(doc.Encabezado.Totales.MontoNeto).toBe(1000);
    expect(doc.Encabezado.Totales.IVA).toBe(190);
    expect(doc.Encabezado.Totales.MontoTotal).toBe(1190);
  });

  it('debe mapear correctamente una boleta (39)', () => {
    const payload = mapearPayloadGenerarDte(
      baseDatos,
      TipoDte.desdeCodigo(39),
      Folio.crear(15),
      firma
    );

    const doc = payload.Documento;
    expect(doc.Encabezado.IdentificacionDTE.TipoDTE).toBe(39);
    expect(doc.Encabezado.IdentificacionDTE.IndicadorServicio).toBe(3);

    expect(doc.Encabezado.Emisor.RazonSocialBoleta).toBe('Mi Empresa');
    expect(doc.Encabezado.Emisor.GiroBoleta).toBe('Ventas');
    // En boleta no se envía RazonSocial ni Giro estándar en el emisor
    expect(doc.Encabezado.Emisor.RazonSocial).toBeUndefined();

    // El receptor es opcional en boletas, pero si viene razonSocial, se incluye
    expect(doc.Encabezado.Receptor.RazonSocial).toBe('Receptor SA');
    expect(doc.Encabezado.Receptor.Giro).toBeUndefined(); // Boleta no pide giro de receptor
  });

  it('boleta nominativa de monto alto: incluye FormaPago igual que una factura (Res. Ex. SII N°44/2025)', () => {
    const payload = mapearPayloadGenerarDte(
      { ...baseDatos, formaPago: 1 },
      TipoDte.desdeCodigo(39),
      Folio.crear(16),
      firma
    );

    const doc = payload.Documento;
    expect(doc.Encabezado.IdentificacionDTE.FormaPago).toBe(1);
  });

  it('boleta sin formaPago en los datos de origen no manda FormaPago (no fuerza un default)', () => {
    const { formaPago, ...sinFormaPago } = baseDatos;
    const payload = mapearPayloadGenerarDte(
      sinFormaPago,
      TipoDte.desdeCodigo(39),
      Folio.crear(17),
      firma
    );

    const doc = payload.Documento;
    expect(doc.Encabezado.IdentificacionDTE.FormaPago).toBeUndefined();
  });

  it('el nodo Referencias de una NC incluye Numero (línea de referencia) y TipoDocumento como string', () => {
    const datosConReferencia = {
      ...baseDatos,
      referencia: {
        tipoDocumento: '61',
        numero: 1,
        fecha: new Date('2026-07-01T00:00:00Z'),
        motivo: 'Anulación de venta',
        codigoReferencia: 1,
        folioReferencia: 42,
        tipoDteReferencia: 33,
      },
    };

    const payload = mapearPayloadGenerarDte(
      datosConReferencia,
      TipoDte.desdeCodigo(61),
      Folio.crear(1),
      firma
    );

    const referencias = payload.Documento.Referencias;
    expect(referencias).toHaveLength(1);
    expect(referencias[0].Numero).toBe(1);
    expect(referencias[0].TipoDocumento).toBe('33');
    expect(typeof referencias[0].TipoDocumento).toBe('string');
    expect(referencias[0].FolioReferencia).toBe(42);
    expect(referencias[0].CodigoReferencia).toBe(1);
    expect(referencias[0].RazonReferencia).toBe('Anulación de venta');
  });

  it('la fecha de emisión y la de la referencia son el día de Chile, no el de UTC (F2.1 del 01-12)', () => {
    const payload = mapearPayloadGenerarDte(
      {
        ...baseDatos,
        // Las 23:30 del 1 de diciembre en Chile son las 02:30 del 2 en UTC.
        fechaEmision: new Date('2026-12-02T02:30:00Z'),
        referencia: {
          tipoDocumento: '33',
          numero: 1,
          fecha: new Date('2026-12-01T01:15:00Z'),
          motivo: 'Anulación de venta',
          codigoReferencia: 1,
          folioReferencia: 42,
          tipoDteReferencia: 33,
        },
      },
      TipoDte.desdeCodigo(61),
      Folio.crear(1),
      firma
    );

    expect(payload.Documento.Encabezado.IdentificacionDTE.FechaEmision).toBe('2026-12-01');
    expect(payload.Documento.Referencias[0].FechaDocumentoReferencia).toBe('2026-11-30');
  });

  it('debe mapear items exentos', () => {
    const datosExentos = {
      ...baseDatos,
      totales: { total: 1000, neto: 0, iva: 0, exento: 1000 },
      detalles: [
        {
          numeroLinea: 1,
          nombre: 'Producto Exento',
          cantidad: 1,
          unidadMedida: 'UNID',
          precioUnitario: 1000,
          monto: 1000,
          exenta: true,
        },
      ],
    };

    const payload = mapearPayloadGenerarDte(
      datosExentos,
      TipoDte.desdeCodigo(33),
      Folio.crear(20),
      firma
    );

    const doc = payload.Documento;
    expect(doc.Encabezado.Totales.MontoExento).toBe(1000);
    expect(doc.Detalles[0].IndicadorExento).toBe(1);
  });
});
