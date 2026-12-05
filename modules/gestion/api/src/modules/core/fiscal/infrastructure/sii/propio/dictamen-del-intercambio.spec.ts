import { dictaminarEnvio } from './dictamen-del-intercambio';
import { EnvioLeido } from './envio-dte.lector';
import { RECEPCION_DEL_DTE, RECEPCION_DEL_ENVIO } from './respuesta-dte-xml.builder';

/**
 * QUÉ SE LE CONTESTA A UN ENVÍO.
 *
 * Esto es lo único que el SII califica en la etapa de intercambio: manda
 * documentos buenos y documentos con algo mal, y mira si el receptor los
 * distingue. Los tests fijan el orden de las causas, que es donde se falla:
 * un archivo dirigido a otro RUT se rechaza aunque los documentos estén
 * perfectos, y uno repetido se rechaza aunque sea idéntico al que ya se aceptó.
 */
describe('El dictamen de un envío recibido', () => {
  const NUESTRO_RUT = '76123456-0';

  const ENVIO: EnvioLeido = {
    setDteId: 'SET_1',
    rutEmisor: '78467868-7',
    rutReceptor: NUESTRO_RUT,
    documentos: [
      {
        tipoDte: 33,
        folio: 1,
        fechaEmision: new Date(2026, 8, 11),
        rutEmisor: '78467868-7',
        rutReceptor: NUESTRO_RUT,
        montoTotal: 916995,
      },
    ],
  };

  const TODO_BIEN = {
    rutPropio: NUESTRO_RUT,
    esquemaValido: true,
    firmaValida: true,
    yaRecibido: false,
  };

  it('acepta lo que viene a nombre nuestro y está bien formado', () => {
    const dictamen = dictaminarEnvio(ENVIO, TODO_BIEN);

    expect(dictamen.estadoDelEnvio).toBe(RECEPCION_DEL_ENVIO.CONFORME);
    expect(dictamen.documentos[0].estado).toBe(RECEPCION_DEL_DTE.RECIBIDO);
  });

  it('rechaza el envío dirigido a otro RUT, aunque venga impecable', () => {
    const dictamen = dictaminarEnvio(
      { ...ENVIO, rutReceptor: '60803000-K' },
      TODO_BIEN,
    );

    expect(dictamen.estadoDelEnvio).toBe(RECEPCION_DEL_ENVIO.RUT_RECEPTOR_NO_CORRESPONDE);
  });

  it('rechaza el archivo repetido, aunque sea idéntico al que ya se aceptó', () => {
    const dictamen = dictaminarEnvio(ENVIO, { ...TODO_BIEN, yaRecibido: true });

    expect(dictamen.estadoDelEnvio).toBe(RECEPCION_DEL_ENVIO.ARCHIVO_REPETIDO);
  });

  it('el esquema manda sobre todo lo demás', () => {
    // Si el archivo no cumple el esquema, no se puede confiar en nada de lo que
    // se leyó adentro, así que esa causa gana.
    const dictamen = dictaminarEnvio(
      { ...ENVIO, rutReceptor: '60803000-K' },
      { ...TODO_BIEN, esquemaValido: false, firmaValida: false, yaRecibido: true },
    );

    expect(dictamen.estadoDelEnvio).toBe(RECEPCION_DEL_ENVIO.ERROR_DE_ESQUEMA);
  });

  it('la firma manda sobre el repetido y sobre el RUT', () => {
    const dictamen = dictaminarEnvio(ENVIO, { ...TODO_BIEN, firmaValida: false, yaRecibido: true });

    expect(dictamen.estadoDelEnvio).toBe(RECEPCION_DEL_ENVIO.ERROR_DE_FIRMA);
  });

  it('marca el documento que viene a nombre de otro', () => {
    const dictamen = dictaminarEnvio(
      {
        ...ENVIO,
        documentos: [ENVIO.documentos[0], { ...ENVIO.documentos[0], folio: 2, rutReceptor: '60803000-K' }],
      },
      TODO_BIEN,
    );

    // El envío entero puede estar bien y traer igual un documento ajeno.
    expect(dictamen.estadoDelEnvio).toBe(RECEPCION_DEL_ENVIO.CONFORME);
    expect(dictamen.documentos[0].estado).toBe(RECEPCION_DEL_DTE.RECIBIDO);
    expect(dictamen.documentos[1].estado).toBe(RECEPCION_DEL_DTE.ERROR_EN_RUT_RECEPTOR);
  });

  it('marca el documento que ya había llegado antes', () => {
    const dictamen = dictaminarEnvio(ENVIO, {
      ...TODO_BIEN,
      documentosYaRecibidos: [{ tipoDte: 33, folio: 1, rutEmisor: '78467868-7' }],
    });

    expect(dictamen.documentos[0].estado).toBe(RECEPCION_DEL_DTE.DTE_REPETIDO);
  });

  it('un mismo RUT escrito distinto sigue siendo el mismo', () => {
    const dictamen = dictaminarEnvio(
      { ...ENVIO, rutReceptor: '76.123.456-0' },
      { ...TODO_BIEN, rutPropio: '76123456-0' },
    );

    expect(dictamen.estadoDelEnvio).toBe(RECEPCION_DEL_ENVIO.CONFORME);
  });
});
