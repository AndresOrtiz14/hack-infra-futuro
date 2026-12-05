import { aviso } from './aviso-de-la-factura';
import { generateKeyPairSync, sign } from 'node:crypto';
import { leerDocumentosDelProveedor } from './documento-del-proveedor';
import { armarFactura, RUT_BOTILLERIA, RUT_DISTRIBUIDORA } from './factura-de-prueba.fixture';
import { revisarTimbre } from './timbre';

/**
 * Las llaves del SII y de los folios se generan para la prueba: las del SII de
 * verdad solo validan, no firman. Que el verificador acepta timbres reales se
 * comprobó a mano con archivos de folios reales de GESTIO SPA (ver
 * `llaves-del-sii.ts`), y esos archivos traen llaves privadas que no van al repo.
 */
const sii = generateKeyPairSync('rsa', { modulusLength: 1024 });
const otroSii = generateKeyPairSync('rsa', { modulusLength: 1024 });
const folios = generateKeyPairSync('rsa', { modulusLength: 1024 });
const CERTIFICADOS = {
  '300': sii.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
  '100': sii.publicKey.export({ type: 'spki', format: 'pem' }).toString(),
};

const aplanar = (xml: string) => xml.replace(/>\s+</g, '><').trim();
const firmar = (xml: string, llave: typeof sii.privateKey) =>
  sign('sha1', Buffer.from(aplanar(xml), 'latin1'), llave).toString('base64');

function timbre(opciones: {
  folio?: number;
  total?: number;
  idk?: string;
  desde?: number;
  hasta?: number;
  firmaDelSii?: typeof sii.privateKey;
}): string {
  const jwk = folios.publicKey.export({ format: 'jwk' }) as { n: string; e: string };
  const b64 = (u: string) => Buffer.from(u, 'base64url').toString('base64');
  const da = `<DA><RE>${RUT_DISTRIBUIDORA}</RE><RS>DISTRIBUIDORA</RS><TD>33</TD><RNG><D>${opciones.desde ?? 1}</D><H>${opciones.hasta ?? 1000}</H></RNG><FA>2026-01-05</FA><RSAPK><M>${b64(jwk.n)}</M><E>${b64(jwk.e)}</E></RSAPK><IDK>${opciones.idk ?? '300'}</IDK></DA>`;
  const caf = `<CAF version="1.0">${da}<FRMA algoritmo="SHA1withRSA">${firmar(da, opciones.firmaDelSii ?? sii.privateKey)}</FRMA></CAF>`;
  const dd = `<DD><RE>${RUT_DISTRIBUIDORA}</RE><TD>33</TD><F>${opciones.folio ?? 100}</F><FE>2026-10-09</FE><RR>${RUT_BOTILLERIA}</RR><RSR>BOTILLERIA SAN ANDRES</RSR><MNT>${opciones.total ?? 1190}</MNT><IT1>PIÑA EN ALMIBAR</IT1>${caf}<TSTED>2026-10-09T10:00:00</TSTED></DD>`;
  return `<TED version="1.0">${dd}<FRMT algoritmo="SHA1withRSA">${firmar(dd, folios.privateKey)}</FRMT></TED>`;
}

function factura(ted: string | null, cambios: { folio?: number; total?: number } = {}) {
  const xml = armarFactura({
    folio: cambios.folio ?? 100,
    neto: 1000,
    iva: 190,
    total: cambios.total ?? 1190,
    renglones: [{ nombre: 'PIÑA EN ALMIBAR', monto: 1000 }],
  }).replace('</Documento>', `${ted ?? ''}</Documento>`);
  return { xml, documento: leerDocumentosDelProveedor(xml)[0] };
}

const revisar = (ted: string | null, cambios: { folio?: number; total?: number } = {}) => {
  const { xml, documento } = factura(ted, cambios);
  return revisarTimbre(xml, documento, CERTIFICADOS);
};

describe('¿esta factura la emitió de verdad ese proveedor?', () => {
  it('con folios autorizados por el SII y el timbre del emisor, está verificada', () => {
    expect(revisar(timbre({}))).toEqual({ estado: 'verificado', motivo: null });
  });

  it('UNA FACTURA INVENTADA: con folios que no firmó el SII, no pasa', () => {
    const r = revisar(timbre({ firmaDelSii: otroSii.privateKey }));
    expect(r.estado).toBe('invalido');
    expect(r.motivo).toMatch(/no los autorizó el SII/);
  });

  it('UNA FACTURA RETOCADA: con el total cambiado, no pasa', () => {
    const r = revisar(timbre({}), { total: 9190 });
    expect(r.estado).toBe('invalido');
    expect(r.motivo).toMatch(/el total/);
  });

  it('con el total cambiado también en el timbre, la firma del emisor ya no calza', () => {
    const retocado = timbre({}).replace('<MNT>1190</MNT>', '<MNT>9190</MNT>');
    const r = revisar(retocado, { total: 9190 });
    expect(r.estado).toBe('invalido');
    expect(r.motivo).toMatch(/modificó o la inventó/);
  });

  it('un folio fuera del rango que autorizó el SII no pasa', () => {
    const r = revisar(timbre({ folio: 5000 }), { folio: 5000 });
    expect(r.estado).toBe('invalido');
    expect(r.motivo).toMatch(/fuera de los autorizados/);
  });

  it('lo firmado con la llave de pruebas del SII es un documento de prueba, no una factura real', () => {
    expect(revisar(timbre({ idk: '100' }))).toMatchObject({ estado: 'de_prueba' });
  });

  it('una llave del SII que no existe no pasa', () => {
    expect(revisar(timbre({ idk: '999' }))).toMatchObject({ estado: 'invalido' });
  });

  it('sin timbre, lo dice', () => {
    expect(revisar(null)).toMatchObject({ estado: 'sin_timbre' });
  });

  it('el aplanado no depende de cómo venga indentado el XML', () => {
    const indentado = timbre({}).replace(/></g, '>\n  <');
    expect(revisar(indentado)).toMatchObject({ estado: 'verificado' });
  });
});

/**
 * Al juntar la casilla con los avisos con código (05-11-2026): el timbre que no
 * calza es lo más grave de la factura, y el que no se pudo revisar se mira.
 */
describe('El timbre como aviso de la factura', () => {
  it('el timbre inválido es un peligro; el que no se pudo revisar, algo que mirar', () => {
    expect(aviso('TIMBRE_INVALIDO', 'x').gravedad).toBe('peligro');
    expect(aviso('TIMBRE_SIN_VERIFICAR', 'x').gravedad).toBe('revisar');
  });
});
