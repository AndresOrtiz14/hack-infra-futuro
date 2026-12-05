import { armarMultipart } from './multipart-del-sii';

/**
 * EL FORMULARIO DE SUBIDA.
 *
 * Lo que se prueba acá es lo que el SII castiga con un error que apunta al
 * lugar equivocado: si el archivo no llega entero, contesta "el esquema del
 * archivo es inválido" en la última línea del documento y uno se va a revisar
 * el XML, que está bien. Ver el comentario de `multipart-del-sii.ts`.
 */
describe('El formulario de subida al SII', () => {
  const XML = '<?xml version="1.0" encoding="ISO-8859-1"?><Raiz><A>1</A></Raiz>';

  function armar() {
    return armarMultipart(
      { rutSender: '21491046', dvSender: '2', rutCompany: '78467868', dvCompany: '7' },
      { campo: 'archivo', nombre: 'RCOF.xml', bytes: Buffer.from(XML, 'latin1'), tipo: 'text/xml' },
    );
  }

  it('EL CUERPO ES UN BUFFER, que es lo único que hace que se mande el largo', () => {
    // Sin esto `fetch` manda el cuerpo por pedazos y sin `Content-Length`, y el
    // CGI del SII lee de menos: el archivo le llega cortado por el final.
    expect(Buffer.isBuffer(armar().bytes)).toBe(true);
  });

  it('el separador viaja en el Content-Type y coincide con el del cuerpo', () => {
    const { bytes, contentType } = armar();
    const separador = contentType.replace('multipart/form-data; boundary=', '');

    expect(contentType.startsWith('multipart/form-data; boundary=')).toBe(true);
    expect(bytes.toString('latin1').startsWith(`--${separador}\r\n`)).toBe(true);
    expect(bytes.toString('latin1').endsWith(`\r\n--${separador}--\r\n`)).toBe(true);
  });

  it('el XML llega entero y sin que le toquen un byte', () => {
    const cuerpo = armar().bytes.toString('latin1');
    const desdeElArchivo = cuerpo.slice(cuerpo.indexOf('\r\n\r\n<?xml') + 4);

    expect(desdeElArchivo.startsWith(XML)).toBe(true);
    expect(cuerpo).toContain('</Raiz>');
  });

  it('los campos van antes del archivo, que es el orden en que el SII lo toma', () => {
    const cuerpo = armar().bytes.toString('latin1');

    expect(cuerpo.indexOf('name="rutSender"')).toBeLessThan(cuerpo.indexOf('name="archivo"'));
    expect(cuerpo).toContain('Content-Disposition: form-data; name="archivo"; filename="RCOF.xml"');
    expect(cuerpo).toContain('Content-Type: text/xml');
  });

  it('EL SEPARADOR NO LLEVA GUIONES EN EL MEDIO, como el que arma Node', () => {
    // El de Node es `----formdata-undici-<numero>`. Este canal es viejo y no
    // vale la pena averiguar si eso le molesta: se usa la forma de `form-data`,
    // la librería que el propio SII recomienda en el anexo 4 de `envio.pdf`.
    const separador = armar().contentType.replace('multipart/form-data; boundary=', '');

    expect(separador).toMatch(/^-{26}\d{24}$/);
  });

  it('dos formularios no comparten separador', () => {
    expect(armar().contentType).not.toEqual(armar().contentType);
  });

  it('el XML en ISO-8859-1 no se reconvierte, porque eso invalidaría la firma', () => {
    const conTilde = '<?xml version="1.0" encoding="ISO-8859-1"?><Raiz>Ñuñoa</Raiz>';
    const bytes = Buffer.from(conTilde, 'latin1');
    const { bytes: cuerpo } = armarMultipart(
      {},
      { campo: 'archivo', nombre: 'a.xml', bytes, tipo: 'text/xml' },
    );

    expect(cuerpo.includes(bytes)).toBe(true);
  });
});
