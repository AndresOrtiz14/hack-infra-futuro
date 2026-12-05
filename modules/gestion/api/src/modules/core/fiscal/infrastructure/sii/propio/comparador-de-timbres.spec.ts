import * as forge from 'node-forge';
import { construirTimbre, type DatosDelTimbre } from './ted.builder';
import {
  compararTimbres,
  extraerTimbre,
  momentoDelTimbre,
  resumirDiferencias,
} from './comparador-de-timbres';

/**
 * EL JUEZ DEL PROYECTO.
 *
 * Esta pieza es la que decide cuándo podemos dejar de pagarle al proveedor por
 * timbrar. Mientras diga que hay diferencias, no se toca producción; cuando
 * diga que calzan sobre documentos reales, sabemos que nuestro timbre es el
 * mismo que el SII ya está aceptando.
 *
 * Por eso lo que estos tests protegen no es el parseo de un XML: es que el juez
 * no mienta. Un comparador que dice "calzan" cuando no calzan es peor que no
 * tener comparador, porque da permiso para emitir mal.
 */
describe('Comparar nuestro timbre contra el del proveedor', () => {
  const par = forge.pki.rsa.generateKeyPair({ bits: 512 });

  const BASE: DatosDelTimbre = {
    rutEmisor: '10932507-4',
    tipoDte: 39,
    folio: 7,
    fechaEmision: new Date('2026-08-11T12:00:00-04:00'),
    rutReceptor: '66666666-6',
    razonSocialReceptor: 'CONSUMIDOR FINAL',
    montoTotal: 8400,
    primerItem: 'Pan amasado',
    nodoCafXml: '<CAF version="1.0"><DA><RE>10932507-4</RE></DA></CAF>',
    llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey),
    momento: new Date('2026-08-11T10:23:45-04:00'),
  };

  it('encuentra el timbre dentro de un documento firmado', () => {
    const documento = `<?xml version="1.0"?><DTE><Documento><Encabezado/>${construirTimbre(BASE)}<Signature/></Documento></DTE>`;

    const ted = extraerTimbre(documento);

    expect(ted).not.toBeNull();
    expect(ted!.startsWith('<TED version="1.0">')).toBe(true);
    expect(ted!.endsWith('</TED>')).toBe(true);
  });

  it('un XML sin timbre lo dice, en vez de devolver basura', () => {
    expect(extraerTimbre('<DTE><Documento/></DTE>')).toBeNull();
  });

  /**
   * Sin esto la comparación sería inútil: el `<TSTED>` lleva la hora en que se
   * generó el timbre, así que el del proveedor y el nuestro nunca coincidirían
   * y todos los documentos aparecerían como distintos por una diferencia que no
   * significa nada.
   */
  it('RESCATA LA HORA DEL OTRO TIMBRE, que es lo que hace posible comparar', () => {
    const delProveedor = construirTimbre(BASE);

    const momento = momentoDelTimbre(delProveedor)!;
    const nuestro = construirTimbre({ ...BASE, momento });

    expect(compararTimbres(nuestro, delProveedor)).toEqual([]);
  });

  it('la hora se lee en hora de Chile y no en UTC, o el timbre se correría de horario', () => {
    const momento = momentoDelTimbre('<TED><DD><TSTED>2026-08-11T10:23:45</TSTED></DD></TED>')!;

    // Agosto es invierno: Chile va 4 horas detrás de UTC.
    expect(momento.toISOString()).toBe('2026-08-11T14:23:45.000Z');
  });

  it('dos timbres iguales no dan ninguna diferencia', () => {
    expect(compararTimbres(construirTimbre(BASE), construirTimbre(BASE))).toEqual([]);
  });

  /**
   * El caso que de verdad va a pasar: los datos están bien y lo que falla es
   * cómo los estamos redondeando. Sin decir el campo, esto sería una tarde
   * mirando dos mil caracteres en una línea.
   */
  it('DICE QUÉ CAMPO ESTÁ MAL, no solo que algo está mal', () => {
    const nuestro = construirTimbre({ ...BASE, montoTotal: 8399 });
    const delProveedor = construirTimbre(BASE);

    const diferencias = compararTimbres(nuestro, delProveedor);

    expect(diferencias.map((d) => d.campo)).toContain('MNT');
    const monto = diferencias.find((d) => d.campo === 'MNT')!;
    expect(monto.nuestro).toBe('8399');
    expect(monto.delProveedor).toBe('8400');
  });

  /**
   * Si los datos calzan y lo único distinto es la firma, el problema no está en
   * lo que decimos sino en CÓMO lo firmamos: la codificación, los espacios o la
   * llave. Poder distinguir esos dos mundos ahorra días.
   */
  it('distingue "los datos están mal" de "la firma está mal"', () => {
    const otra = forge.pki.rsa.generateKeyPair({ bits: 512 });
    const nuestro = construirTimbre({ ...BASE, llavePrivadaPem: forge.pki.privateKeyToPem(otra.privateKey) });

    const diferencias = compararTimbres(nuestro, construirTimbre(BASE));

    expect(diferencias.map((d) => d.campo)).toEqual(['FRMT']);
  });

  /**
   * ESTE ES EL ESCENARIO QUE MÁS NOS IMPORTA DETECTAR.
   *
   * Al construir el timbre le sacamos los espacios al nodo `<CAF>`, porque así
   * lo pide la regla del SII. Pero es el único punto donde no tenemos certeza
   * hasta ver un timbre real del proveedor: si él lo dejara con la indentación
   * con que viene del archivo, nuestros timbres nunca calzarían y habría que
   * cambiar esa línea.
   *
   * Acá se simula justo eso. Si el comparador no lo viera, pasaríamos días
   * buscando el problema en la firma.
   */
  it('SI EL PROVEEDOR NO LE SACA LOS ESPACIOS AL CAF, lo detecta', () => {
    const nuestro = construirTimbre(BASE);
    const comoSiNoLosSacara = nuestro.replace('<CAF version="1.0"><DA>', '<CAF version="1.0">\n  <DA>');

    const diferencias = compararTimbres(nuestro, comoSiNoLosSacara);

    expect(diferencias.map((d) => d.campo)).toContain('CAF');
  });

  it('un CAF de otro rango de folios también se nota', () => {
    const otroCaf = construirTimbre({
      ...BASE,
      nodoCafXml: '<CAF version="1.0"><DA><RE>76543210-9</RE></DA></CAF>',
    });

    expect(compararTimbres(otroCaf, construirTimbre(BASE)).map((d) => d.campo)).toContain('CAF');
  });

  it('un campo que falta de un lado también es una diferencia', () => {
    const mutilado = construirTimbre(BASE).replace(/<IT1>[^<]*<\/IT1>/, '');

    const diferencias = compararTimbres(mutilado, construirTimbre(BASE));

    expect(diferencias.find((d) => d.campo === 'IT1')?.nuestro).toBe('(no está)');
  });

  it('el resumen se puede leer de un vistazo en el registro', () => {
    expect(resumirDiferencias([])).toBe('calzan');

    const resumen = resumirDiferencias(compararTimbres(
      construirTimbre({ ...BASE, montoTotal: 1 }),
      construirTimbre(BASE),
    ));

    expect(resumen).toContain('MNT');
    expect(resumen).toContain('8400');
  });
});
