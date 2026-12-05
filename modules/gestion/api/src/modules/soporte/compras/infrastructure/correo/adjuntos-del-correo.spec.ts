import MailComposer from 'nodemailer/lib/mail-composer';
import { adjuntosDelCorreo } from './adjuntos-del-correo';

const correoCrudo = (adjuntos: Array<{ filename: string; content: Buffer; contentType?: string }>) =>
  new MailComposer({
    from: 'Facturación Distribuidora <dte@distribuidora.cl>',
    to: 'botilleria@facturas.higestio.com',
    subject: 'Envío de DTE',
    text: 'Adjuntamos la factura.',
    attachments: adjuntos,
  })
    .compile()
    .build();

describe('los XML que trae un correo', () => {
  it('se queda con el XML, deja el PDF, y conserva las eñes del ISO-8859-1', async () => {
    const xml = '<?xml version="1.0" encoding="ISO-8859-1"?><DTE><NmbItem>PIÑA EN ALMÍBAR</NmbItem></DTE>';
    const crudo = await correoCrudo([
      { filename: 'DTE_33_4521.xml', content: Buffer.from(xml, 'latin1'), contentType: 'application/xml' },
      { filename: 'Factura 4521.pdf', content: Buffer.from('%PDF-1.7'), contentType: 'application/pdf' },
    ]);
    const leido = await adjuntosDelCorreo(crudo);
    expect(leido.remitente).toBe('dte@distribuidora.cl');
    expect(leido.adjuntos).toEqual([{ nombre: 'DTE_33_4521.xml', xml }]);
  });

  it('reconoce el XML por el tipo aunque el nombre no termine en .xml', async () => {
    const crudo = await correoCrudo([
      { filename: 'documento', content: Buffer.from('<DTE/>'), contentType: 'text/xml' },
    ]);
    expect((await adjuntosDelCorreo(crudo)).adjuntos).toHaveLength(1);
  });

  it('un correo sin adjuntos no trae nada', async () => {
    expect((await adjuntosDelCorreo(await correoCrudo([]))).adjuntos).toEqual([]);
  });

  it('UN CORREO CON CIENTOS DE PARTES se rechaza antes de leerlo: el lector se quedaba pegado', async () => {
    const muchas = Array.from({ length: 250 }, (_, i) => ({
      filename: `p${i}.txt`,
      content: Buffer.from('x'),
      contentType: 'text/plain',
    }));
    await expect(adjuntosDelCorreo(await correoCrudo(muchas))).rejects.toMatchObject({
      response: { code: 'CORREO_CON_DEMASIADAS_PARTES' },
    });
  });
});
