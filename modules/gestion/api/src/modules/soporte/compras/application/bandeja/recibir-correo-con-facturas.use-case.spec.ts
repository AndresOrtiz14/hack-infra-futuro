import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import {
  BandejaDeFacturasRepository,
  DocumentoDeLaBandeja,
  DocumentoQueLlego,
} from '../../domain/repositories/bandeja-de-facturas.repository';
import {
  armarFactura,
  ENVIO_DE_LA_DISTRIBUIDORA,
  RUT_BOTILLERIA,
} from '../../domain/factura-del-proveedor/factura-de-prueba.fixture';
import { EnElNegocioPort } from '../ports/en-el-negocio.port';
import { NegocioDeLaCasillaPort } from '../ports/negocio-de-la-casilla.port';
import { RutDelNegocioPort } from '../ports/rut-del-negocio.port';
import { RecibirCorreoConFacturasUseCase } from './recibir-correo-con-facturas.use-case';

class BandejaEnMemoria extends BandejaDeFacturasRepository {
  readonly guardados: Array<DocumentoQueLlego & { negocio: string }> = [];
  negocioActual = '';
  llegadosAntes = 0;

  guardarSiEsNuevo(documento: DocumentoQueLlego): Promise<boolean> {
    const repetido = this.guardados.some(
      (g) =>
        g.negocio === this.negocioActual &&
        g.rutEmisor === documento.rutEmisor &&
        g.tipoDte === documento.tipoDte &&
        g.folio === documento.folio &&
        g.huella === documento.huella,
    );
    if (!repetido) this.guardados.push({ ...documento, negocio: this.negocioActual });
    return Promise.resolve(!repetido);
  }
  porRevisar(): Promise<{ documentos: DocumentoDeLaBandeja[]; total: number }> {
    return Promise.resolve({ documentos: [], total: 0 });
  }
  llegadosDesde(): Promise<number> {
    return Promise.resolve(this.llegadosAntes);
  }
  archivo(_id: UniqueEntityId): Promise<{ nombreArchivo: string; xml: string } | null> {
    return Promise.resolve(null);
  }
  descartar(): Promise<boolean> {
    return Promise.resolve(false);
  }
}

describe('lo que llega a la casilla de facturas', () => {
  let bandeja: BandejaEnMemoria;
  let rutPropio: string | null;

  const negocios: NegocioDeLaCasillaPort = {
    porDireccion: (d) => Promise.resolve(d === 'botilleria@facturas.higestio.com' ? 'negocio-1' : null),
    direccionDelNegocio: () => Promise.resolve(null),
  };

  beforeEach(() => {
    bandeja = new BandejaEnMemoria();
    rutPropio = RUT_BOTILLERIA;
  });

  const recibir = (
    adjuntos = [{ nombre: 'DTE.xml', xml: ENVIO_DE_LA_DISTRIBUIDORA }],
    para = 'botilleria@facturas.higestio.com',
  ) => {
    const enElNegocio: EnElNegocioPort = {
      correr: (negocioId, trabajo) => {
        bandeja.negocioActual = negocioId;
        return trabajo();
      },
    };
    const rut: RutDelNegocioPort = { rut: () => Promise.resolve(rutPropio) };
    return new RecibirCorreoConFacturasUseCase(negocios, bandeja, rut, enElNegocio).execute(
      { para, remitente: 'dte@distribuidora.cl', adjuntos },
      new Date(2026, 9, 11, 9),
    );
  };

  it('cada documento del envío queda en la bandeja del negocio de esa dirección', async () => {
    const r = await recibir();
    expect(r).toMatchObject({ deUnNegocio: true, nuevos: 2, repetidos: 0, ajenos: 0, guardarCopia: false });
    expect(bandeja.guardados.map((g) => [g.negocio, g.tipoDte, g.folio])).toEqual([
      ['negocio-1', 33, 4521],
      ['negocio-1', 61, 311],
    ]);
    expect(bandeja.guardados[0]).toMatchObject({
      rutEmisor: '96989120-4',
      razonSocialEmisor: 'DISTRIBUIDORA DEL SUR & CIA LTDA',
      montoTotal: 51712,
      fechaEmision: '2026-10-09',
      remitente: 'dte@distribuidora.cl',
    });
  });

  it('CADA DOCUMENTO SE GUARDA CON SU PROPIO XML, no con el envío entero', async () => {
    // Guardar el envío entero por cada documento multiplicaba el archivo: un
    // correo de 1 MB con 3.000 documentos dejaba 3 GB escritos.
    await recibir();
    const [factura, nota] = bandeja.guardados;
    expect(factura.xml).toContain('<Folio>4521</Folio>');
    expect(factura.xml).not.toContain('<Folio>311</Folio>');
    expect(nota.xml).toContain('<Folio>311</Folio>');
    expect(factura.xml.length).toBeLessThan(ENVIO_DE_LA_DISTRIBUIDORA.length);
  });

  it('el timbre se revisa y se guarda lo que dijo: el de la factura de prueba es inventado', async () => {
    await recibir();
    expect(bandeja.guardados[0].timbre).toBe('invalido');
    expect(bandeja.guardados[0].motivoDelTimbre).toMatch(/./);
  });

  it('el mismo correo dos veces no duplica nada', async () => {
    await recibir();
    expect(await recibir()).toMatchObject({ nuevos: 0, repetidos: 2 });
    expect(bandeja.guardados).toHaveLength(2);
  });

  it('UNA VERSIÓN DISTINTA DEL MISMO FOLIO NO SE DESCARTA: si la primera era falsa, la verdadera igual queda', async () => {
    await recibir();
    const otra = ENVIO_DE_LA_DISTRIBUIDORA.replace('MANI SALADO MARCO POLO', 'MANI SALADO OTRA MARCA');
    expect(await recibir([{ nombre: 'DTE.xml', xml: otra }])).toMatchObject({ nuevos: 1, repetidos: 1 });
    expect(bandeja.guardados.filter((g) => g.folio === 4521)).toHaveLength(2);
  });

  it('una dirección que no es de ningún negocio no guarda nada, y pide copia al respaldo', async () => {
    expect(await recibir(undefined, 'nadie@facturas.higestio.com')).toMatchObject({
      deUnNegocio: false,
      guardarCopia: true,
    });
    expect(bandeja.guardados).toHaveLength(0);
  });

  it('SIN RUT DEL NEGOCIO NO ENTRA NADA: no hay cómo saber qué es suyo', async () => {
    rutPropio = null;
    expect(await recibir()).toMatchObject({ sinRutDelNegocio: true, nuevos: 0, guardarCopia: true });
    expect(bandeja.guardados).toHaveLength(0);
  });

  it('lo que viene a nombre de otra empresa no entra, y pide copia', async () => {
    rutPropio = '77777777-7';
    expect(await recibir()).toMatchObject({ nuevos: 0, ajenos: 2, guardarCopia: true });
    expect(bandeja.guardados).toHaveLength(0);
  });

  it('los adjuntos que no son facturas (acuses, respuestas) se cuentan y se dejan', async () => {
    const r = await recibir([
      { nombre: 'respuesta.xml', xml: '<?xml version="1.0"?><RespuestaDTE><Resultado/></RespuestaDTE>' },
      { nombre: 'DTE.xml', xml: ENVIO_DE_LA_DISTRIBUIDORA },
    ]);
    expect(r).toMatchObject({ nuevos: 2, noSonFacturas: 1 });
  });

  it('UN CORREO CON CIENTOS DE DOCUMENTOS se corta en cien, y el resto va al respaldo', async () => {
    const muchos = Array.from({ length: 150 }, (_, i) =>
      armarFactura({ folio: i + 1, neto: 100, iva: 19, total: 119, renglones: [{ nombre: 'X', monto: 100 }] }),
    ).map((xml, i) => ({ nombre: `DTE_${i}.xml`, xml }));
    const r = await recibir(muchos);
    expect(r).toMatchObject({ nuevos: 100, sobreElTope: 50, guardarCopia: true });
  });

  it('pasado el tope del día, no entra nada más ese día', async () => {
    bandeja.llegadosAntes = 299;
    expect(await recibir()).toMatchObject({ nuevos: 1, sobreElTope: 1 });
  });
});
