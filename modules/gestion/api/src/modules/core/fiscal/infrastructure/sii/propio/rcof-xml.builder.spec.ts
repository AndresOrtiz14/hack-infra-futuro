import {
  construirDocumentoConsumoFolios,
  envolverConsumoFolios,
  identificadorDelConsumo,
  resumenSinVentas,
  resumirFolios,
  type PartesDelConsumoDeFolios,
} from './rcof-xml.builder';
import { ConsumoDeFoliosInvalidoException } from '../../../fiscal.exceptions';

/**
 * EL RESUMEN DE VENTAS DIARIAS.
 *
 * Los tres primeros tests son de contraste: reproducen, carácter por carácter,
 * tres reportes reales que el SII aceptó en producción. Están elegidos para
 * cubrir las tres formas que el archivo toma en la vida real: un día sin ventas,
 * un día normal, y un día con folios anulados, que es el único que parte los
 * rangos y el único que llegó con corrección.
 *
 * El resto fija las trampas que rompen sin síntoma: la tasa en cero, el folio
 * cero, los rangos desordenados y los que no cuadran con lo declarado.
 *
 * Los tres momentos de firma vienen del propio identificador de cada archivo,
 * que trae la hora en segundos. Que la carátula salga igual prueba de paso que
 * la hora se escribe en horario de Chile: dos de los tres caen en horario de
 * verano, así que un reloj en UTC daría otra hora.
 */
describe('El resumen de ventas diarias que se le manda al SII', () => {
  const EMISOR = '76881221-7';

  const BASE = {
    rutEmisor: EMISOR,
    rutEnvia: '13412179-3',
    fechaResolucion: '2014-08-22',
    numeroResolucion: 80,
    secuenciaDeEnvio: 1,
  };

  function armar(partes: Omit<PartesDelConsumoDeFolios, 'id'>): string {
    return construirDocumentoConsumoFolios({
      ...partes,
      id: identificadorDelConsumo(partes.rutEmisor, partes.dia, partes.momento),
    });
  }

  it('reproduce un día sin ventas aceptado por el SII', () => {
    const documento = armar({
      ...BASE,
      dia: '2020-11-01',
      momento: new Date(1606849590 * 1000),
      resumenes: [resumenSinVentas(39), resumenSinVentas(61)],
    });

    expect(documento).toBe(
      [
        '<DocumentoConsumoFolios ID="RCOF_768812217_20201101_1606849590">',
        '    <Caratula version="1.0">',
        '      <RutEmisor>76881221-7</RutEmisor>',
        '      <RutEnvia>13412179-3</RutEnvia>',
        '      <FchResol>2014-08-22</FchResol>',
        '      <NroResol>80</NroResol>',
        '      <FchInicio>2020-11-01</FchInicio>',
        '      <FchFinal>2020-11-01</FchFinal>',
        '      <SecEnvio>1</SecEnvio>',
        '      <TmstFirmaEnv>2020-12-01T16:06:30</TmstFirmaEnv>',
        '    </Caratula>',
        '    <Resumen>',
        '      <TipoDocumento>39</TipoDocumento>',
        '      <MntTotal>0</MntTotal>',
        '      <FoliosEmitidos>0</FoliosEmitidos>',
        '      <FoliosAnulados>0</FoliosAnulados>',
        '      <FoliosUtilizados>0</FoliosUtilizados>',
        '    </Resumen>',
        '    <Resumen>',
        '      <TipoDocumento>61</TipoDocumento>',
        '      <MntTotal>0</MntTotal>',
        '      <FoliosEmitidos>0</FoliosEmitidos>',
        '      <FoliosAnulados>0</FoliosAnulados>',
        '      <FoliosUtilizados>0</FoliosUtilizados>',
        '    </Resumen>',
        '  </DocumentoConsumoFolios>',
      ].join('\n'),
    );
  });

  it('reproduce un día con ventas aceptado por el SII', () => {
    const documento = armar({
      ...BASE,
      dia: '2022-08-05',
      momento: new Date(1660000601 * 1000),
      resumenes: [
        resumirFolios({
          tipoDocumento: 39,
          foliosEmitidos: rango(33408, 33469),
          montoNeto: 2395375,
          montoIva: 455125,
          tasaIva: 19,
          montoTotal: 2850500,
        }),
        resumenSinVentas(61),
      ],
    });

    expect(documento).toBe(
      [
        '<DocumentoConsumoFolios ID="RCOF_768812217_20220805_1660000601">',
        '    <Caratula version="1.0">',
        '      <RutEmisor>76881221-7</RutEmisor>',
        '      <RutEnvia>13412179-3</RutEnvia>',
        '      <FchResol>2014-08-22</FchResol>',
        '      <NroResol>80</NroResol>',
        '      <FchInicio>2022-08-05</FchInicio>',
        '      <FchFinal>2022-08-05</FchFinal>',
        '      <SecEnvio>1</SecEnvio>',
        '      <TmstFirmaEnv>2022-08-08T19:16:41</TmstFirmaEnv>',
        '    </Caratula>',
        '    <Resumen>',
        '      <TipoDocumento>39</TipoDocumento>',
        '      <MntNeto>2395375</MntNeto>',
        '      <MntIva>455125</MntIva>',
        '      <TasaIVA>19</TasaIVA>',
        '      <MntTotal>2850500</MntTotal>',
        '      <FoliosEmitidos>62</FoliosEmitidos>',
        '      <FoliosAnulados>0</FoliosAnulados>',
        '      <FoliosUtilizados>62</FoliosUtilizados>',
        '      <RangoUtilizados>',
        '        <Inicial>33408</Inicial>',
        '        <Final>33469</Final>',
        '      </RangoUtilizados>',
        '    </Resumen>',
        '    <Resumen>',
        '      <TipoDocumento>61</TipoDocumento>',
        '      <MntTotal>0</MntTotal>',
        '      <FoliosEmitidos>0</FoliosEmitidos>',
        '      <FoliosAnulados>0</FoliosAnulados>',
        '      <FoliosUtilizados>0</FoliosUtilizados>',
        '    </Resumen>',
        '  </DocumentoConsumoFolios>',
      ].join('\n'),
    );
  });

  it('reproduce un día con folios anulados, que es el que parte los rangos', () => {
    const emitidos = [...rango(2910, 2928), ...rango(2930, 2968), ...rango(2970, 3024)];

    const documento = armar({
      ...BASE,
      // Este día se corrigió: el archivo completo de nuevo, con la secuencia en 2.
      secuenciaDeEnvio: 2,
      dia: '2021-01-04',
      momento: new Date(1612164558 * 1000),
      resumenes: [
        resumirFolios({
          tipoDocumento: 39,
          foliosEmitidos: emitidos,
          foliosAnulados: [2929, 2969],
          montoNeto: 4503190,
          montoIva: 855610,
          tasaIva: 19,
          montoTotal: 5358800,
        }),
        resumirFolios({
          tipoDocumento: 61,
          foliosEmitidos: [58, 59],
          montoNeto: 154201,
          montoIva: 29299,
          tasaIva: 19,
          montoTotal: 183500,
        }),
      ],
    });

    expect(documento).toBe(
      [
        '<DocumentoConsumoFolios ID="RCOF_768812217_20210104_1612164558">',
        '    <Caratula version="1.0">',
        '      <RutEmisor>76881221-7</RutEmisor>',
        '      <RutEnvia>13412179-3</RutEnvia>',
        '      <FchResol>2014-08-22</FchResol>',
        '      <NroResol>80</NroResol>',
        '      <FchInicio>2021-01-04</FchInicio>',
        '      <FchFinal>2021-01-04</FchFinal>',
        '      <SecEnvio>2</SecEnvio>',
        '      <TmstFirmaEnv>2021-02-01T04:29:18</TmstFirmaEnv>',
        '    </Caratula>',
        '    <Resumen>',
        '      <TipoDocumento>39</TipoDocumento>',
        '      <MntNeto>4503190</MntNeto>',
        '      <MntIva>855610</MntIva>',
        '      <TasaIVA>19</TasaIVA>',
        '      <MntTotal>5358800</MntTotal>',
        '      <FoliosEmitidos>113</FoliosEmitidos>',
        '      <FoliosAnulados>2</FoliosAnulados>',
        '      <FoliosUtilizados>115</FoliosUtilizados>',
        '      <RangoUtilizados>',
        '        <Inicial>2910</Inicial>',
        '        <Final>2928</Final>',
        '      </RangoUtilizados>',
        '      <RangoUtilizados>',
        '        <Inicial>2930</Inicial>',
        '        <Final>2968</Final>',
        '      </RangoUtilizados>',
        '      <RangoUtilizados>',
        '        <Inicial>2970</Inicial>',
        '        <Final>3024</Final>',
        '      </RangoUtilizados>',
        '      <RangoAnulados>',
        '        <Inicial>2929</Inicial>',
        '        <Final>2929</Final>',
        '      </RangoAnulados>',
        '      <RangoAnulados>',
        '        <Inicial>2969</Inicial>',
        '        <Final>2969</Final>',
        '      </RangoAnulados>',
        '    </Resumen>',
        '    <Resumen>',
        '      <TipoDocumento>61</TipoDocumento>',
        '      <MntNeto>154201</MntNeto>',
        '      <MntIva>29299</MntIva>',
        '      <TasaIVA>19</TasaIVA>',
        '      <MntTotal>183500</MntTotal>',
        '      <FoliosEmitidos>2</FoliosEmitidos>',
        '      <FoliosAnulados>0</FoliosAnulados>',
        '      <FoliosUtilizados>2</FoliosUtilizados>',
        '      <RangoUtilizados>',
        '        <Inicial>58</Inicial>',
        '        <Final>59</Final>',
        '      </RangoUtilizados>',
        '    </Resumen>',
        '  </DocumentoConsumoFolios>',
      ].join('\n'),
    );
  });

  it('el archivo va en ISO-8859-1, con la firma pegada al cierre', () => {
    const archivo = envolverConsumoFolios('<DocumentoConsumoFolios ID="X"/>', '<Signature/>');

    expect(archivo).toBe(
      '<?xml version="1.0" encoding="ISO-8859-1"?>\n' +
        '<ConsumoFolios xmlns="http://www.sii.cl/SiiDte"' +
        ' xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"' +
        ' xsi:schemaLocation="http://www.sii.cl/SiiDte ConsumoFolio_v10.xsd" version="1.0">\n' +
        '  <DocumentoConsumoFolios ID="X"/>\n' +
        '<Signature/></ConsumoFolios>\n',
    );
  });

  it('el identificador no puede empezar con un dígito, porque es un xs:ID', () => {
    const id = identificadorDelConsumo(EMISOR, '2026-08-13', new Date(1755100000 * 1000));

    expect(id).toBe('RCOF_768812217_20260813_1755100000');
    expect(id).toMatch(/^[A-Za-z_]/);
  });

  describe('las trampas que rompen el reporte sin síntoma', () => {
    function conResumenes(resumenes: PartesDelConsumoDeFolios['resumenes']) {
      return () =>
        armar({ ...BASE, dia: '2026-08-13', momento: new Date(1755100000 * 1000), resumenes });
    }

    it('la tasa de IVA en cero se omite, porque el esquema no admite 0', () => {
      const documento = conResumenes([
        { ...resumirFolios({ tipoDocumento: 41, foliosEmitidos: [1], montoTotal: 1000 }), tasaIva: 0 },
      ])();

      expect(documento).not.toContain('TasaIVA');
      expect(documento).toContain('<MntTotal>1000</MntTotal>');
    });

    it('una tasa fuera del rango del esquema se rechaza antes de mandarla', () => {
      expect(
        conResumenes([
          { ...resumirFolios({ tipoDocumento: 39, foliosEmitidos: [1], montoTotal: 1 }), tasaIva: 0.001 },
        ]),
      ).toThrow(ConsumoDeFoliosInvalidoException);
    });

    it('el folio 0 no existe para el SII', () => {
      expect(conResumenes([resumirFolios({ tipoDocumento: 39, foliosEmitidos: [0], montoTotal: 0 })])).toThrow(
        /folio 0 no existe/,
      );
    });

    it('un día sin ventas no lleva rangos, en vez de llevarlos en cero', () => {
      const documento = conResumenes([resumenSinVentas(39)])();

      expect(documento).not.toContain('Rango');
      expect(documento).not.toContain('<Inicial>0</Inicial>');
    });

    it('los folios desordenados salen ordenados y agrupados por tramo', () => {
      const resumen = resumirFolios({
        tipoDocumento: 39,
        foliosEmitidos: [12, 10, 11, 20],
        montoTotal: 0,
      });

      expect(resumen.rangosUtilizados).toEqual([
        { inicial: 10, final: 12 },
        { inicial: 20, final: 20 },
      ]);
      expect(resumen.foliosEmitidos).toBe(4);
    });

    it('dos rangos que se pisan no se arreglan solos: significa un folio contado dos veces', () => {
      expect(
        conResumenes([
          {
            tipoDocumento: 39,
            montoTotal: 0,
            foliosEmitidos: 80,
            foliosAnulados: 0,
            rangosUtilizados: [
              { inicial: 1, final: 50 },
              { inicial: 25, final: 30 },
            ],
            rangosAnulados: [],
          },
        ]),
      ).toThrow(/se pisan/);
    });

    it('los rangos tienen que cubrir exactamente lo declarado', () => {
      expect(
        conResumenes([
          {
            tipoDocumento: 39,
            montoTotal: 0,
            foliosEmitidos: 10,
            foliosAnulados: 0,
            rangosUtilizados: [{ inicial: 1, final: 5 }],
            rangosAnulados: [],
          },
        ]),
      ).toThrow(/cubren 5 folios pero se declararon 10/);
    });

    it('los folios utilizados son los emitidos más los anulados, y se calculan solos', () => {
      const documento = conResumenes([
        resumirFolios({
          tipoDocumento: 39,
          foliosEmitidos: [1, 2, 3],
          foliosAnulados: [4],
          montoTotal: 0,
        }),
      ])();

      expect(documento).toContain('<FoliosEmitidos>3</FoliosEmitidos>');
      expect(documento).toContain('<FoliosAnulados>1</FoliosAnulados>');
      expect(documento).toContain('<FoliosUtilizados>4</FoliosUtilizados>');
    });

    it('un tipo no puede venir en dos resúmenes', () => {
      expect(conResumenes([resumenSinVentas(39), resumenSinVentas(39)])).toThrow(/repetidos/);
    });

    it('la secuencia de envío arranca en 1: reenviar el mismo día pide subirla', () => {
      expect(() =>
        armar({
          ...BASE,
          secuenciaDeEnvio: 0,
          dia: '2026-08-13',
          momento: new Date(1755100000 * 1000),
          resumenes: [resumenSinVentas(39)],
        }),
      ).toThrow(/SecEnvio/);
    });

    it('el RUT va sin puntos, con guion y con la K en mayúscula', () => {
      expect(() =>
        armar({
          ...BASE,
          rutEmisor: '76.881.221-7',
          dia: '2026-08-13',
          momento: new Date(1755100000 * 1000),
          resumenes: [resumenSinVentas(39)],
        }),
      ).toThrow(/RutEmisor/);
    });
  });

  function rango(desde: number, hasta: number): number[] {
    return Array.from({ length: hasta - desde + 1 }, (_, i) => desde + i);
  }
});
