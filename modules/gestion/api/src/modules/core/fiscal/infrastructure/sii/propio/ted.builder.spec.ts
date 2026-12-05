import * as forge from 'node-forge';
import { construirTimbre, type DatosDelTimbre } from './ted.builder';

/**
 * EL TIMBRE, QUE ES LO QUE HACE VÁLIDO AL DOCUMENTO.
 *
 * Estos tests no comprueban que el XML "se vea bien". Comprueban las cuatro
 * reglas propias que el SII le puso al timbre y que no valen para el resto del
 * documento, porque cada una de ellas, mal hecha, produce un documento que se
 * imprime perfecto, se le entrega al cliente, y el SII rechaza horas después.
 *
 * Cuando la comparación contra el proveedor no calce, es acá donde hay que
 * mirar.
 */
describe('El timbre electrónico', () => {
  const par = forge.pki.rsa.generateKeyPair({ bits: 512 });
  const LLAVE_PEM = forge.pki.privateKeyToPem(par.privateKey);

  /** Con indentación, como viene el nodo dentro del archivo del SII. */
  const NODO_CAF = `<CAF version="1.0">
    <DA>
      <RE>10932507-4</RE>
      <RNG><D>1</D><H>100</H></RNG>
    </DA>
    <FRMA algoritmo="SHA1withRSA">firma-del-sii</FRMA>
  </CAF>`;

  const BASE: DatosDelTimbre = {
    rutEmisor: '10932507-4',
    tipoDte: 39,
    folio: 7,
    fechaEmision: new Date('2026-08-11T12:00:00-04:00'),
    rutReceptor: '66666666-6',
    razonSocialReceptor: 'CONSUMIDOR FINAL',
    montoTotal: 8400,
    primerItem: 'Pan amasado',
    nodoCafXml: NODO_CAF,
    llavePrivadaPem: LLAVE_PEM,
    momento: new Date('2026-08-11T10:23:45-04:00'),
  };

  function partes(ted: string) {
    return {
      dd: ted.match(/<DD>[\s\S]*<\/DD>/)![0],
      firma: ted.match(/<FRMT[^>]*>([^<]*)<\/FRMT>/)![1],
    };
  }

  /**
   * Verifica como verifica el SII: aplanando primero.
   *
   * El `<DD>` que va escrito en el documento conserva la indentación del nodo
   * `<CAF>`, pero la firma se calculó sobre el texto sin espacios entre
   * etiquetas. Quien verifique sin normalizar va a concluir que la firma está
   * mala cuando está perfecta, y es un error que cuesta días.
   */
  function validaSobre(dd: string, firmaBase64: string, codificacion: BufferEncoding): boolean {
    const aplanado = dd.replace(/>\s+</g, '><');
    const resumen = forge.md.sha1.create();
    resumen.update(Buffer.from(aplanado, codificacion).toString('binary'));
    try {
      return par.publicKey.verify(resumen.digest().bytes(), forge.util.decode64(firmaBase64));
    } catch {
      // Con una firma de otra llave, forge revienta en vez de devolver false.
      // Para lo que estos tests preguntan, reventar es un "no valida".
      return false;
    }
  }

  it('la firma valida contra la llave que venía en el CAF', () => {
    const { dd, firma } = partes(construirTimbre(BASE));

    expect(validaSobre(dd, firma, 'latin1')).toBe(true);
  });

  /**
   * LA REGLA QUE MÁS CARO SALE EQUIVOCAR.
   *
   * En un comercio chileno siempre hay una eñe o un acento en alguna parte. En
   * UTF-8 una "ñ" son dos bytes y en ISO-8859-1 es uno, así que firmar sobre la
   * codificación equivocada da una firma que no valida. El documento sale, se
   * imprime, se entrega, y el SII lo rechaza después sin explicar por qué.
   */
  it('FIRMA SOBRE ISO-8859-1 Y NO SOBRE UTF-8, que con una eñe es la diferencia', () => {
    const { dd, firma } = partes(
      construirTimbre({ ...BASE, razonSocialReceptor: 'PANADERÍA ÑUÑOA' }),
    );

    expect(dd).toContain('PANADERÍA ÑUÑOA');
    expect(validaSobre(dd, firma, 'latin1')).toBe(true);
    // Y la prueba de que la elección importa: sobre UTF-8 la misma firma falla.
    expect(validaSobre(dd, firma, 'utf8')).toBe(false);
  });

  /**
   * Comprobado contra el proveedor el 13-08-2026: se firma sobre el texto
   * aplanado, pero en el documento el `<CAF>` va como vino del SII. Firmando
   * así, nuestra firma salió IDÉNTICA a la suya para el mismo documento.
   *
   * Aplanar también la salida sería reescribir un nodo que el SII firmó, y
   * escribir sin aplanar antes de firmar daría una firma que no valida. Los dos
   * errores son fáciles de cometer y ninguno se nota hasta el veredicto.
   */
  it('LOS CAMPOS NUESTROS VAN SIN ESPACIOS Y EL CAF CONSERVA LOS SUYOS', () => {
    const ted = construirTimbre(BASE);

    // Lo que armamos nosotros, pegado.
    expect(ted).toContain('<DD><RE>10932507-4</RE><TD>39</TD>');
    expect(ted).toContain('</TSTED></DD><FRMT');
    // Y el nodo del SII, con su indentación intacta.
    expect(ted).toContain('<CAF version="1.0">\n    <DA>');
  });

  it('la firma se calcula sobre el texto aplanado, no sobre el indentado', () => {
    const conIndentacion = construirTimbre(BASE);
    const yaAplanado = construirTimbre({
      ...BASE,
      nodoCafXml: NODO_CAF.replace(/>\s+</g, '><'),
    });

    // Mismo documento, el CAF escrito distinto, y la MISMA firma: es la prueba
    // de que lo que se firma es la versión aplanada en los dos casos.
    expect(partes(conIndentacion).firma).toBe(partes(yaAplanado).firma);
  });

  /**
   * El SII lee el `<DD>` por posición además de por nombre. Un campo movido de
   * lugar es un documento rechazado.
   */
  it('los campos van en el orden exacto que pide el SII', () => {
    const { dd } = partes(construirTimbre(BASE));

    // Solo los campos propios del DD: adentro del CAF hay etiquetas con los
    // mismos nombres (`<RE>`) que son del SII y no nuestras.
    const antesDelCaf = dd.slice(0, dd.indexOf('<CAF'));
    const orden = [...antesDelCaf.matchAll(/<([A-Z0-9]+)>/g)].map((m) => m[1]);

    expect(orden).toEqual(['DD', 'RE', 'TD', 'F', 'FE', 'RR', 'RSR', 'MNT', 'IT1']);
    expect(dd.indexOf('<CAF')).toBeGreaterThan(dd.indexOf('<IT1>'));
    expect(dd.indexOf('<TSTED>')).toBeGreaterThan(dd.indexOf('</CAF>'));
  });

  it('el monto va entero, porque el SII no acepta centavos acá', () => {
    const { dd } = partes(construirTimbre({ ...BASE, montoTotal: 8399.6 }));

    expect(dd).toContain('<MNT>8400</MNT>');
  });

  it('recorta la razón social y el item en 40, que es donde el SII corta', () => {
    const largo = 'A'.repeat(60);
    const { dd } = partes(
      construirTimbre({ ...BASE, razonSocialReceptor: largo, primerItem: largo }),
    );

    expect(dd).toContain(`<RSR>${'A'.repeat(40)}</RSR>`);
    expect(dd).toContain(`<IT1>${'A'.repeat(40)}</IT1>`);
  });

  it('un negocio que se llama "Pérez & Hijos" no rompe el XML', () => {
    const { dd, firma } = partes(
      construirTimbre({ ...BASE, razonSocialReceptor: 'Pérez & Hijos' }),
    );

    expect(dd).toContain('Pérez &amp; Hijos');
    // Y sigue firmado sobre lo que de verdad viaja, ya escapado.
    expect(validaSobre(dd, firma, 'latin1')).toBe(true);
  });

  /**
   * Sin esto, comparar nuestro timbre contra el del proveedor sería imposible:
   * dos corridas del mismo documento darían textos distintos y nunca sabríamos
   * si la diferencia es real.
   */
  it('el mismo documento da siempre el mismo timbre', () => {
    expect(construirTimbre(BASE)).toBe(construirTimbre(BASE));
  });

  it('la fecha y la hora van sin zona horaria, como las pide el SII', () => {
    const { dd } = partes(construirTimbre(BASE));

    expect(dd).toContain('<FE>2026-08-11</FE>');
    expect(dd).toContain('<TSTED>2026-08-11T10:23:45</TSTED>');
  });

  it('firmado con OTRA llave, no valida: la del CAF es la única que sirve', () => {
    const otra = forge.pki.rsa.generateKeyPair({ bits: 512 });
    const { dd, firma } = partes(
      construirTimbre({ ...BASE, llavePrivadaPem: forge.pki.privateKeyToPem(otra.privateKey) }),
    );

    expect(validaSobre(dd, firma, 'latin1')).toBe(false);
  });
});
