import { EnvioIlegibleError, leerEnvioDte } from './envio-dte.lector';

/**
 * LEER UN ENVÍO AJENO.
 *
 * El caso que importa es el del digest: un envío trae una firma por documento y
 * una del envío entero, y el acuse tiene que devolver la ÚLTIMA. Devolver la del
 * primer documento produce un acuse que valida contra el esquema y apunta al
 * documento equivocado.
 */
describe('Leer un envío que llegó', () => {
  const ENVIO = `<?xml version="1.0" encoding="ISO-8859-1"?>
<EnvioDTE xmlns="http://www.sii.cl/SiiDte" version="1.0">
<SetDTE ID="SET_FACTURA_784678687">
<Caratula version="1.0">
<RutEmisor>78467868-7</RutEmisor>
<RutEnvia>21491046-2</RutEnvia>
<RutReceptor>76123456-0</RutReceptor>
<FchResol>2026-09-09</FchResol>
<NroResol>0</NroResol>
<TmstFirmaEnv>2026-09-11T18:00:00</TmstFirmaEnv>
<SubTotDTE><TpoDTE>33</TpoDTE><NroDTE>2</NroDTE></SubTotDTE>
</Caratula>
<DTE version="1.0"><Documento ID="F1T33">
<Encabezado>
<IdDoc><TipoDTE>33</TipoDTE><Folio>1</Folio><FchEmis>2026-09-11</FchEmis></IdDoc>
<Emisor><RUTEmisor>78467868-7</RUTEmisor><RznSoc>GESTIO SPA</RznSoc></Emisor>
<Receptor><RUTRecep>76123456-0</RUTRecep></Receptor>
<Totales><MntNeto>770584</MntNeto><IVA>146411</IVA><MntTotal>916995</MntTotal></Totales>
</Encabezado>
</Documento><Signature><DigestValue>DIGEST-DEL-DOCUMENTO-1</DigestValue></Signature></DTE>
<DTE version="1.0"><Documento ID="F2T33">
<Encabezado>
<IdDoc><TipoDTE>33</TipoDTE><Folio>2</Folio><FchEmis>2026-09-10</FchEmis></IdDoc>
<Emisor><RUTEmisor>78467868-7</RUTEmisor></Emisor>
<Receptor><RUTRecep>76123456-0</RUTRecep></Receptor>
<Totales><MntTotal>5610034</MntTotal></Totales>
</Encabezado>
</Documento><Signature><DigestValue>DIGEST-DEL-DOCUMENTO-2</DigestValue></Signature></DTE>
</SetDTE>
<Signature><DigestValue>DIGEST-DEL-ENVIO</DigestValue></Signature>
</EnvioDTE>`;

  it('saca lo que hace falta para contestar', () => {
    const envio = leerEnvioDte(ENVIO);

    expect(envio.setDteId).toBe('SET_FACTURA_784678687');
    expect(envio.rutEmisor).toBe('78467868-7');
    expect(envio.rutReceptor).toBe('76123456-0');
    expect(envio.documentos).toHaveLength(2);
    expect(envio.documentos[0]).toEqual({
      tipoDte: 33,
      folio: 1,
      fechaEmision: new Date(2026, 8, 11),
      rutEmisor: '78467868-7',
      rutReceptor: '76123456-0',
      montoTotal: 916995,
    });
    expect(envio.documentos[1].folio).toBe(2);
    expect(envio.documentos[1].montoTotal).toBe(5610034);
  });

  it('el digest es el del envío, no el del primer documento', () => {
    expect(leerEnvioDte(ENVIO).digest).toBe('DIGEST-DEL-ENVIO');
  });

  it('la fecha se lee en hora de Chile y no en UTC', () => {
    const fecha = leerEnvioDte(ENVIO).documentos[1].fechaEmision;

    // Un `new Date('2026-09-10')` a secas cae en UTC y en Chile se lee como el
    // día 9. En un acuse eso es contestar con otra fecha que la del documento.
    expect(fecha.getDate()).toBe(10);
    expect(fecha.getMonth()).toBe(8);
  });

  it('un archivo sin SetDTE no se puede contestar', () => {
    expect(() => leerEnvioDte('<html>esto no es un envío</html>')).toThrow(EnvioIlegibleError);
  });
});
