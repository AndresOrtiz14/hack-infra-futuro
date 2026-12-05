import { FiscalConsultaPublicaAdapter } from './fiscal-consulta-publica.adapter';

/**
 * LO QUE SE PRUEBA ACÁ ES CUÁNDO **NO** HAY QUE IMPRIMIR EL QR.
 *
 * La consulta pública exige folio. Un documento a medio emitir devolvería 404,
 * y el comprador se llevaría un código que no lleva a ninguna parte: peor que
 * un ticket sin código, porque parece que el negocio hizo algo mal.
 */
describe('La dirección pública del documento de una venta', () => {
  const conDte = (dte: unknown, ted: string | null = '<TED version="1.0">…</TED>') =>
    new FiscalConsultaPublicaAdapter(
      { execute: () => Promise.resolve(dte) } as never,
      { execute: () => Promise.resolve(ted) } as never,
    );

  const DTE_EMITIDO = {
    dteId: '3f8d2a1c-0000-4000-8000-abcdef123456',
    tipoDte: 39,
    tipoDteDescripcion: 'Boleta electrónica',
    folio: 77,
    estado: 'aceptado',
    trackId: '123',
  };

  afterEach(() => {
    delete process.env.URL_PUBLICA;
  });

  it('entrega el código del SII, que es con lo que el papel se titula', async () => {
    // Sin él, el PDF de 80 mm no puede escribir "BOLETA ELECTRÓNICA" ni
    // distinguir la boleta afecta de la exenta.
    expect((await conDte(DTE_EMITIDO).paraComprobante('la-venta'))?.tipoDte).toBe(39);
  });

  /**
   * EL NÚMERO QUE LLEVA EL PAPEL. Fiscal asigna el folio al emitir; la venta lo
   * guarda recién cuando el SII acepta, media hora después. Si el papel lo
   * tomara de la venta, en ese rato saldría sin número y declarándose
   * comprobante de cortesía, que es el papel que el comerciante manda por
   * WhatsApp apenas cobra.
   */
  it('entrega el folio del documento, que lo tiene desde que se emitió', async () => {
    expect((await conDte(DTE_EMITIDO).paraComprobante('la-venta'))?.folio).toBe(77);
  });

  it('el documento recién enviado ya trae su folio, sin esperar el veredicto del SII', async () => {
    const enviado = { ...DTE_EMITIDO, estado: 'enviado', trackId: '987' };

    expect((await conDte(enviado).paraComprobante('la-venta'))?.folio).toBe(77);
  });

  /**
   * UN DOCUMENTO RECHAZADO CONSERVA SU FOLIO, pero no es la boleta de nadie: el
   * papel se declara representación impresa cuando tiene folio, y hacerlo sobre
   * algo que el SII rebotó sería mentirle al comprador.
   */
  it('NO ENTREGA EL FOLIO DE UN DOCUMENTO RECHAZADO, aunque lo tenga guardado', async () => {
    const rechazado = { ...DTE_EMITIDO, estado: 'rechazado' };

    const documento = await conDte(rechazado).paraComprobante('la-venta');

    expect(documento?.folio).toBeNull();
    // Lo demás sigue igual que hoy: el papel se imprime, solo que sin declararse
    // el documento.
    expect(documento?.tipoDte).toBe(39);
    expect(documento?.url).toContain('/boleta/');
  });

  it('arma la dirección con el identificador del documento, no con el de la venta', async () => {
    expect((await conDte(DTE_EMITIDO).paraComprobante('la-venta'))?.url).toBe(
      'https://higestio.com/boleta/3f8d2a1c-0000-4000-8000-abcdef123456',
    );
  });

  it('SIN FOLIO NO HAY DIRECCIÓN: la consulta pública lo exige', async () => {
    expect(await conDte({ ...DTE_EMITIDO, folio: null }).paraComprobante('la-venta')).toBeNull();
  });

  it('sin DTE tampoco, que es el comprobante interno', async () => {
    expect(await conDte(null).paraComprobante('la-venta')).toBeNull();
  });

  it('respeta la URL configurada y no deja doble barra', async () => {
    process.env.URL_PUBLICA = 'https://demo.higestio.com/';

    expect((await conDte(DTE_EMITIDO).paraComprobante('la-venta'))?.url).toBe(
      'https://demo.higestio.com/boleta/3f8d2a1c-0000-4000-8000-abcdef123456',
    );
  });

  it('trae el timbre del XML firmado, que es lo que hace al papel representación impresa', async () => {
    const documento = await conDte(DTE_EMITIDO, '<TED version="1.0">el timbre</TED>').paraComprobante('la-venta');

    expect(documento?.ted).toBe('<TED version="1.0">el timbre</TED>');
  });

  it('SIN TIMBRE DEVUELVE null, no una cadena vacía: el papel tiene que poder distinguir', async () => {
    const documento = await conDte(DTE_EMITIDO, null).paraComprobante('la-venta');

    expect(documento?.ted).toBeNull();
    expect(documento?.url).toContain('/boleta/');
  });

  it('NO LLEVA EL SUBDOMINIO DEL NEGOCIO: el que escanea es un comprador, no un usuario', async () => {
    const url = (await conDte(DTE_EMITIDO).paraComprobante('la-venta'))?.url;

    expect(url).not.toContain('sunegocio');
    expect(url?.startsWith('https://higestio.com/boleta/')).toBe(true);
  });
});
