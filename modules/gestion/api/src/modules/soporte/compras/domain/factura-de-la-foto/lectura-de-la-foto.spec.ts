import { cuadrarDocumento } from '../factura-del-proveedor/cuadrar-documento';
import { leerDocumentosDelProveedor } from '../factura-del-proveedor/documento-del-proveedor';
import { LecturaDeLaFoto, ordenarLosImpuestos, revisarLaLectura, rutCanonico, xmlDeLaLectura } from './lectura-de-la-foto';

/** Una factura de botillería inventada, que cuadra: la del mockup. */
function lecturaQueCuadra(cambios: Partial<LecturaDeLaFoto> = {}): LecturaDeLaFoto {
  return {
    tipo: 'factura',
    varios: false,
    completa: true,
    rutEmisor: '76.481.230-1',
    razonSocial: 'DISTRIBUIDORA DEL SUR LTDA. & CIA',
    rutReceptor: null,
    folio: 184302,
    fecha: '2026-11-07',
    vence: null,
    neto: 87060,
    exento: null,
    iva: 16541,
    impuestos: [
      { cod: '26', tasa: 20.5, monto: 3887 },
      { cod: '271', tasa: 18, monto: 3564 },
      { cod: '24', tasa: 31.5, monto: 10376 },
      { cod: '27', tasa: 10, monto: 1536 },
    ],
    descuento: null,
    total: 122964,
    l: [
      { c: 24, d: 'CERVEZA LATA 470CC', p: 790, m: 18960, i: '26' },
      { c: 12, d: 'BEBIDA 3LT', p: 1650, m: 19800, i: '271' },
      { c: 6, d: 'PISCO 35° 1LT', p: 5490, m: 32940, i: '24' },
      { c: 48, d: 'AGUA MIN 500CC', p: 320, m: 15360, i: '27' },
    ],
    ...cambios,
  };
}

describe('revisarLaLectura', () => {
  it('cuadra cuando las partes dan el total y los renglones dan el neto', () => {
    expect(revisarLaLectura(lecturaQueCuadra())).toEqual({ cuadra: true, motivo: null, pedirOtraFoto: false });
  });

  it('un número mal leído en un renglón no cuadra, y se relee sin pedir otra foto', () => {
    const lectura = lecturaQueCuadra();
    lectura.l[2] = { ...lectura.l[2], m: 32040 };
    expect(revisarLaLectura(lectura)).toEqual({ cuadra: false, motivo: 'NO_CUADRA', pedirOtraFoto: false });
  });

  it('el total mal leído no cuadra', () => {
    expect(revisarLaLectura(lecturaQueCuadra({ total: 122864 })).motivo).toBe('NO_CUADRA');
  });

  it('lo que una foto nueva arregla pide otra foto: cortada, varios documentos, otro papel', () => {
    expect(revisarLaLectura(lecturaQueCuadra({ completa: false }))).toMatchObject({ motivo: 'FOTO_CORTADA', pedirOtraFoto: true });
    expect(revisarLaLectura(lecturaQueCuadra({ total: null }))).toMatchObject({ motivo: 'FOTO_CORTADA', pedirOtraFoto: true });
    expect(revisarLaLectura(lecturaQueCuadra({ varios: true })).motivo).toBe('VARIOS_DOCUMENTOS');
    expect(revisarLaLectura(lecturaQueCuadra({ tipo: 'boleta' })).motivo).toBe('NO_ES_FACTURA');
    expect(revisarLaLectura(lecturaQueCuadra({ tipo: 'guia' })).motivo).toBe('NO_ES_FACTURA');
  });

  it('sin RUT válido, folio o fecha pide otra foto', () => {
    expect(revisarLaLectura(lecturaQueCuadra({ rutEmisor: '76.481.230-4' })).motivo).toBe('FALTAN_DATOS');
    expect(revisarLaLectura(lecturaQueCuadra({ folio: null })).motivo).toBe('FALTAN_DATOS');
    expect(revisarLaLectura(lecturaQueCuadra({ fecha: '2026-02-30' })).motivo).toBe('FALTAN_DATOS');
  });

  it('el descuento general del pie explica la diferencia entre renglones y neto', () => {
    const lectura = lecturaQueCuadra({ neto: 82060, iva: 15591, descuento: 5000, total: 122964 - 5000 - 950 });
    expect(revisarLaLectura(lectura).cuadra).toBe(true);
  });

  it('tolera el redondeo de un peso por renglón', () => {
    const lectura = lecturaQueCuadra();
    lectura.l[0] = { ...lectura.l[0], m: 18962 };
    expect(revisarLaLectura(lectura).cuadra).toBe(true);
  });
});

describe('rutCanonico', () => {
  it('saca puntos y revisa el dígito verificador', () => {
    expect(rutCanonico('76.481.230-1')).toBe('76481230-1');
    expect(rutCanonico('76481230-4')).toBeNull();
    expect(rutCanonico('11.111.111-1')).toBe('11111111-1');
    expect(rutCanonico('cualquier cosa')).toBeNull();
  });
});

describe('xmlDeLaLectura', () => {
  it('arma un XML que el lector de facturas de siempre entiende, con los mismos montos', () => {
    const [documento] = leerDocumentosDelProveedor(xmlDeLaLectura(lecturaQueCuadra(), '77777777-7'));
    expect(documento).toMatchObject({
      tipoDte: 33,
      folio: 184302,
      fechaEmision: '2026-11-07',
      emisor: { rut: '76481230-1', razonSocial: 'DISTRIBUIDORA DEL SUR LTDA. & CIA' },
      receptor: { rut: '77777777-7' },
    });
    expect(documento.totales).toMatchObject({ neto: 87060, iva: 16541, total: 122964 });
    expect(documento.renglones.map((r) => [r.nombre, r.cantidad, r.monto, r.codigoImpuestoAdicional])).toEqual([
      ['CERVEZA LATA 470CC', 24, 18960, '26'],
      ['BEBIDA 3LT', 12, 19800, '271'],
      ['PISCO 35° 1LT', 6, 32940, '24'],
      ['AGUA MIN 500CC', 48, 15360, '27'],
    ]);
  });

  it('el impuesto a las bebidas queda como costo de cada renglón al cuadrar', () => {
    const [documento] = leerDocumentosDelProveedor(xmlDeLaLectura(lecturaQueCuadra(), '77777777-7'));
    const cuadrado = cuadrarDocumento(documento);
    expect(cuadrado.renglones.map((r) => r.impuestoAdicional)).toEqual([3887, 3564, 10376, 1536]);
    expect(cuadrado.avisos.filter((a) => a.codigo === 'MONTOS_NO_CALZAN')).toEqual([]);
  });

  it('el receptor que se lee en la foto manda sobre el del negocio', () => {
    const [documento] = leerDocumentosDelProveedor(
      xmlDeLaLectura(lecturaQueCuadra({ rutReceptor: '11.111.111-1' }), '77777777-7'),
    );
    expect(documento.receptor.rut).toBe('11111111-1');
  });

  it('un texto con etiquetas no se cuela en el XML', () => {
    const lectura = lecturaQueCuadra();
    lectura.l[0] = { ...lectura.l[0], d: '<MntTotal>1</MntTotal>' };
    const [documento] = leerDocumentosDelProveedor(xmlDeLaLectura(lectura, null));
    expect(documento.totales.total).toBe(122964);
    expect(documento.renglones[0].nombre).toBe('<MntTotal>1</MntTotal>');
  });

  it('la exenta y la nota de crédito llevan su tipo', () => {
    expect(leerDocumentosDelProveedor(xmlDeLaLectura(lecturaQueCuadra({ tipo: 'nota_credito' }), null))[0].tipoDte).toBe(61);
    const exenta = leerDocumentosDelProveedor(xmlDeLaLectura(lecturaQueCuadra({ tipo: 'factura_exenta' }), null))[0];
    expect(exenta.tipoDte).toBe(34);
    expect(exenta.renglones.every((r) => r.indicadorExencion === 1)).toBe(true);
  });
});

describe('ordenarLosImpuestos', () => {
  const codigos = (l: LecturaDeLaFoto) => ({ pie: l.impuestos.map((i) => i.cod), renglones: l.l.map((r) => r.i) });
  const correctos = { pie: ['26', '271', '24', '27'], renglones: ['26', '271', '24', '27'] };

  it('la tasa del papel fija el código cuando el modelo puso el nombre', () => {
    const nombres = ['ILA CERVEZA', 'ILA BEBIDAS', 'ILA LICORES', 'ILA AGUAS'];
    const base = lecturaQueCuadra();
    const leida = lecturaQueCuadra({
      impuestos: base.impuestos.map((i, k) => ({ ...i, cod: nombres[k] })),
      l: base.l.map((r, k) => ({ ...r, i: nombres[k] })),
    });
    expect(codigos(ordenarLosImpuestos(leida))).toEqual(correctos);
  });

  it('dos impuestos con el mismo código equivocado: cada renglón va donde cuadran las sumas', () => {
    const base = lecturaQueCuadra();
    const leida = lecturaQueCuadra({
      impuestos: base.impuestos.map((i) => (i.cod === '271' ? { ...i, cod: '27' } : i)),
      l: base.l.map((r) => (r.i === '271' ? { ...r, i: '27' } : r)),
    });
    expect(codigos(ordenarLosImpuestos(leida))).toEqual(correctos);
  });

  it('si las sumas no deciden, el renglón queda sin código para que el lector lo reparta', () => {
    const leida = lecturaQueCuadra({
      impuestos: [
        { cod: '27', tasa: 18, monto: 1800 },
        { cod: '27', tasa: 10, monto: 1000 },
      ],
      l: [
        { c: 1, d: 'A', p: 10000, m: 10000, i: '27' },
        { c: 1, d: 'B', p: 10000, m: 10000, i: '27' },
      ],
    });
    expect(codigos(ordenarLosImpuestos(leida))).toEqual({ pie: ['271', '27'], renglones: [null, null] });
  });

  it('lo que ya venía bien no cambia, y el XML sale con los códigos corregidos', () => {
    expect(codigos(ordenarLosImpuestos(lecturaQueCuadra()))).toEqual(correctos);
    const leida = lecturaQueCuadra({
      impuestos: lecturaQueCuadra().impuestos.map((i) => (i.cod === '27' ? { ...i, cod: '28' } : i)),
    });
    expect(xmlDeLaLectura(leida, null)).toContain('<TipoImp>27</TipoImp><TasaImp>10</TasaImp>');
  });
});
