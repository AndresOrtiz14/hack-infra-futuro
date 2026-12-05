/**
 * EL BANCO DE PRUEBAS PARA EMITIR POR NUESTRA CUENTA.
 *
 * Le pide a SimpleAPI que genere un documento, le saca el timbre que armó él, y
 * lo compara contra el que armamos nosotros con los mismos datos. Si calzan,
 * nuestro timbre es el mismo que el SII ya está aceptando.
 *
 * POR QUÉ ESTO EXISTE. Emitir por cuenta propia significa que si el XML sale
 * mal, el SII rechaza documentos que el comerciante ya imprimió y entregó. No
 * hay forma de "probar con cuidado" en producción. Este script es la única
 * manera de saber si vamos bien SIN arriesgar una venta: el proveedor hace de
 * juez, porque sus documentos el SII los acepta hoy.
 *
 * TODO EL MATERIAL ES SINTÉTICO Y SE GENERA ACÁ:
 *  - El certificado es autofirmado y se crea en el momento.
 *  - El CAF se arma con una llave nuestra, no es de nadie.
 *  - No se toca el certificado de ningún cliente ni se gasta un folio real.
 *  - `dte/generar` NO manda nada al SII: solo arma y firma el XML.
 *  - Va en ambiente de certificación.
 *
 * Uso:
 *   SIMPLEAPI_KEY=... npx ts-node -r tsconfig-paths/register scripts/comparar-con-simpleapi.ts
 *
 * El `-r tsconfig-paths/register` NO es opcional: sin él, los imports con `@shared`
 * no se resuelven y el script muere antes de empezar.
 *
 * La apikey NO se pone en el comando si se puede evitar: queda en el historial
 * del shell. Conviene exportarla antes, o leerla de Railway.
 *
 * LO QUE YA RESOLVIÓ (13-08-2026), para no volver a averiguarlo:
 *  1. El XML del proveedor viene en ISO-8859-1. Leerlo como UTF-8 convierte
 *     cada eñe en basura y hace aparecer diferencias que no existen.
 *  2. La firma del timbre se calcula sobre el texto SIN espacios entre
 *     etiquetas, incluido el nodo del CAF.
 *  3. Pero el `<CAF>` se ESCRIBE en el documento tal como vino del SII, con su
 *     indentación intacta. Las dos cosas a la vez.
 *  Con eso, nuestra firma sale idéntica carácter por carácter a la suya.
 */
import * as forge from 'node-forge';
import { DatosDteOrigen } from '../src/modules/core/fiscal/domain/datos-dte-origen';
import { TipoDte } from '../src/modules/core/fiscal/domain/value-objects/tipo-dte.vo';
import { construirDocumento } from '../src/modules/core/fiscal/infrastructure/sii/propio/dte-xml.builder';
import { construirTimbre } from '../src/modules/core/fiscal/infrastructure/sii/propio/ted.builder';
import { firmarDocumento } from '../src/modules/core/fiscal/infrastructure/sii/propio/xmldsig.firmador';
import {
  compararTimbres,
  extraerTimbre,
  momentoDelTimbre,
  resumirDiferencias,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/comparador-de-timbres';

const RUT_EMPRESA = '76192083-9';
const RUT_CERTIFICADO = '11111111-1';
const CLAVE_CERTIFICADO = 'prueba';

/**
 * Un certificado autofirmado. Solo tiene que existir para que haya con qué
 * firmar. Se devuelven además sus PEM: como somos nosotros los que lo
 * generamos, tenemos su llave privada, y eso permite construir NUESTRA firma
 * del documento y compararla contra la del proveedor carácter por carácter.
 */
function certificadoDePrueba(): { pfx: Buffer; llavePrivadaPem: string; certificadoPem: string } {
  const par = forge.pki.rsa.generateKeyPair({ bits: 1024 });
  const certificado = forge.pki.createCertificate();
  certificado.publicKey = par.publicKey;
  certificado.serialNumber = '01';
  certificado.validity.notBefore = new Date(2026, 0, 1);
  certificado.validity.notAfter = new Date(2028, 0, 1);
  const sujeto = [
    { name: 'commonName', value: 'PRUEBA TIMBRE' },
    { name: 'countryName', value: 'CL' },
    { shortName: 'OU', value: RUT_CERTIFICADO },
  ];
  certificado.setSubject(sujeto);
  certificado.setIssuer(sujeto);
  certificado.sign(par.privateKey, forge.md.sha256.create());
  const p12 = forge.pkcs12.toPkcs12Asn1(par.privateKey, [certificado], CLAVE_CERTIFICADO, {
    algorithm: '3des',
  });
  return {
    pfx: Buffer.from(forge.asn1.toDer(p12).getBytes(), 'binary'),
    llavePrivadaPem: forge.pki.privateKeyToPem(par.privateKey),
    certificadoPem: forge.pki.certificateToPem(certificado),
  };
}

/**
 * Un CAF con la forma del que manda el SII, con saltos de línea entre etiquetas
 * como los trae el de verdad. Ese detalle importa: con un CAF en una sola línea
 * la comparación da un falso positivo.
 */
function cafDePrueba(desde: number, hasta: number) {
  const par = forge.pki.rsa.generateKeyPair({ bits: 512 });
  const privadaPem = forge.pki.privateKeyToPem(par.privateKey);
  const publicaPem = forge.pki.publicKeyToPem(par.publicKey);
  const modulo = forge.util.encode64(
    forge.util.hexToBytes(par.publicKey.n.toString(16).padStart(128, '0')),
  );
  const da =
    `<DA>\r\n<RE>${RUT_EMPRESA}</RE>\r\n<RS>EMPRESA DE PRUEBA</RS>\r\n<TD>39</TD>\r\n` +
    `<RNG>\r\n<D>${desde}</D>\r\n<H>${hasta}</H>\r\n</RNG>\r\n<FA>2026-08-01</FA>\r\n` +
    `<RSAPK>\r\n<M>${modulo}</M>\r\n<E>Aw==</E>\r\n</RSAPK>\r\n<IDK>100</IDK>\r\n</DA>`;
  const nodoCaf = `<CAF version="1.0">\r\n${da}\r\n<FRMA algoritmo="SHA1withRSA">firmadelsii</FRMA>\r\n</CAF>`;
  const xml = `<AUTORIZACION>${nodoCaf}<RSASK>${privadaPem}</RSASK><RSAPUBK>${publicaPem}</RSAPUBK></AUTORIZACION>`;
  return { xml, nodoCaf, privadaPem };
}

/** Los mismos datos para los dos lados, o la comparación no significa nada. */
const DOCUMENTO = {
  folio: 1,
  fechaEmision: new Date(2026, 7, 11),
  rutReceptor: '66666666-6',
  // Con acento y con eñe A PROPÓSITO: es lo que destapa un error de codificación.
  razonSocialReceptor: 'PANADERÍA ÑUÑOA',
  montoTotal: 8400,
  neto: 7059,
  iva: 1341,
  primerItem: 'Pan amasado',
};

async function main(): Promise<void> {
  const apiKey = process.env.SIMPLEAPI_KEY;
  if (!apiKey) {
    console.error('Falta SIMPLEAPI_KEY en el entorno.');
    console.error('Por ejemplo: export SIMPLEAPI_KEY=$(railway variables --service higestio --kv | grep ^SIMPLEAPI_KEY= | cut -d= -f2-)');
    process.exit(1);
  }

  const caf = cafDePrueba(DOCUMENTO.folio, DOCUMENTO.folio + 99);
  const credenciales = certificadoDePrueba();

  const form = new FormData();
  form.append('input', JSON.stringify(payloadParaSimpleApi()));
  form.append('files', new Blob([credenciales.pfx]), 'certificado.pfx');
  form.append('files2', new Blob([Buffer.from(caf.xml, 'utf8')]), 'caf.xml');

  console.log('Pidiendo el documento a SimpleAPI (ambiente de certificación)...');
  const respuesta = await fetch('https://api.simpleapi.cl/api/v1/dte/generar', {
    method: 'POST',
    headers: { Authorization: apiKey },
    body: form,
    signal: AbortSignal.timeout(60_000),
  });

  // NO `respuesta.text()`: eso decodifica como UTF-8 y el XML viene en
  // ISO-8859-1. Ver el punto 1 del comentario de arriba.
  const cuerpo = Buffer.from(await respuesta.arrayBuffer()).toString('latin1');
  if (!respuesta.ok) {
    console.error(`\nSimpleAPI respondió ${respuesta.status}:`);
    console.error(cuerpo.slice(0, 700));
    process.exit(1);
  }

  const suTimbre = extraerTimbre(cuerpo);
  if (suTimbre === null) {
    console.error('\nLa respuesta llegó bien pero no trae <TED>:');
    console.error(cuerpo.slice(0, 700));
    process.exit(1);
  }

  // Se le toma la hora al timbre del proveedor: el `<TSTED>` lleva el momento
  // en que se generó, así que sin esto ningún par de timbres calzaría jamás.
  const momento = momentoDelTimbre(suTimbre);
  const nuestro = construirTimbre({
    rutEmisor: RUT_EMPRESA,
    tipoDte: 39,
    folio: DOCUMENTO.folio,
    fechaEmision: DOCUMENTO.fechaEmision,
    rutReceptor: DOCUMENTO.rutReceptor,
    razonSocialReceptor: DOCUMENTO.razonSocialReceptor,
    montoTotal: DOCUMENTO.montoTotal,
    primerItem: DOCUMENTO.primerItem,
    nodoCafXml: caf.nodoCaf,
    llavePrivadaPem: caf.privadaPem,
    momento: momento ?? DOCUMENTO.fechaEmision,
  });

  const diferencias = compararTimbres(nuestro, suTimbre);
  console.log('\n' + '='.repeat(60));
  console.log('TIMBRE: ' + (diferencias.length === 0 ? 'CALZA' : `${diferencias.length} DIFERENCIAS`));
  console.log('='.repeat(60));
  console.log(resumirDiferencias(diferencias));

  compararElDocumento(cuerpo, suTimbre);
  compararLaFirma(cuerpo, credenciales);

  if (diferencias.length > 0) {
    // Distinguir "los datos están mal" de "la firma está mal" ahorra días: si
    // lo único distinto es FRMT, el problema no es lo que decimos sino cómo lo
    // firmamos (codificación, espacios o llave).
    const soloLaFirma = diferencias.every((d) => d.campo === 'FRMT');
    console.log(
      soloLaFirma
        ? '\nLos datos calzan y solo falla la firma: mirar codificación, espacios y llave.'
        : '\nHay datos que no calzan: revisar esos campos antes de mirar la firma.',
    );
    process.exit(1);
  }
}

/**
 * Compara el `<Documento>` entero, línea por línea.
 *
 * Se le toman prestados al proveedor tres cosas que por naturaleza no pueden
 * coincidir: el identificador del documento, la hora de firma y el timbre. Las
 * tres se probaron aparte; acá lo que se está midiendo es la traducción de
 * nuestros datos a los nombres del SII.
 *
 * El diff es por líneas porque el XML lleva `\r\n` entre cada etiqueta: una
 * línea distinta es un campo distinto, y se lee de un vistazo.
 */
function compararElDocumento(xmlDelProveedor: string, suTimbre: string): void {
  const suDocumento = xmlDelProveedor.match(/<Documento\b[\s\S]*?<\/Documento>/)?.[0];
  if (!suDocumento) {
    console.log('\nNo se encontró el <Documento> en la respuesta.');
    return;
  }

  const id = suDocumento.match(/<Documento ID="([^"]+)"/)?.[1] ?? 'T_0';
  const marca = suDocumento.match(
    /<TmstFirma>(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})<\/TmstFirma>/,
  );
  const momentoDeFirma = marca
    ? new Date(+marca[1], +marca[2] - 1, +marca[3], +marca[4], +marca[5], +marca[6])
    : DOCUMENTO.fechaEmision;

  const nuestro = construirDocumento({
    datos: datosDeOrigen(),
    tipoDte: TipoDte.desdeCodigo(39),
    folio: DOCUMENTO.folio,
    timbre: suTimbre,
    id,
    momentoDeFirma,
  });

  const mias = nuestro.split('\r\n');
  const suyas = suDocumento.split('\r\n');
  const distintas: { linea: number; nuestro: string; proveedor: string }[] = [];
  for (let i = 0; i < Math.max(mias.length, suyas.length); i++) {
    if (mias[i] !== suyas[i]) {
      distintas.push({ linea: i + 1, nuestro: mias[i] ?? '(falta)', proveedor: suyas[i] ?? '(falta)' });
    }
  }

  console.log('\n' + '='.repeat(60));
  console.log(
    'DOCUMENTO: ' + (distintas.length === 0 ? 'CALZA ENTERO' : `${distintas.length} LÍNEAS DISTINTAS`),
  );
  console.log('='.repeat(60));
  console.log(`nuestro: ${mias.length} líneas | proveedor: ${suyas.length} líneas`);
  for (const d of distintas.slice(0, 20)) {
    console.log(`\n  línea ${d.linea}`);
    console.log(`    nuestro:   ${d.nuestro}`);
    console.log(`    proveedor: ${d.proveedor}`);
  }
}

/**
 * Compara NUESTRA firma contra la del proveedor, sobre SU MISMO documento.
 *
 * Firmar el documento de ellos y no el nuestro es a propósito: aísla la firma.
 * Si el resumen calza, la canonicalización está bien; si además calza la firma,
 * el algoritmo y la llave están bien. Cualquier problema del constructor del
 * documento se descarta, porque el documento es el mismo.
 *
 * Esto se puede hacer solo porque el certificado lo generamos nosotros y por lo
 * tanto tenemos su llave privada. Con un certificado real de un cliente sería
 * imposible: el proveedor firmaría con una llave que nosotros no repetimos.
 */
function compararLaFirma(
  xmlDelProveedor: string,
  credenciales: { llavePrivadaPem: string; certificadoPem: string },
): void {
  const suDocumento = xmlDelProveedor.match(/<Documento\b[\s\S]*?<\/Documento>/)?.[0];
  const suFirma = xmlDelProveedor.match(/<Signature\b[\s\S]*?<\/Signature>/)?.[0];
  if (!suDocumento || !suFirma) {
    console.log('\nNo se encontró la firma en la respuesta.');
    return;
  }
  const id = suDocumento.match(/<Documento ID="([^"]+)"/)?.[1] ?? '';

  const nuestra = firmarDocumento(suDocumento, id, credenciales);

  const valor = (xml: string, etiqueta: string) =>
    xml.match(new RegExp(`<${etiqueta}>([\\s\\S]*?)</${etiqueta}>`))?.[1]?.replace(/\s+/g, '') ?? '(no está)';

  const miResumen = valor(nuestra, 'DigestValue');
  const suResumen = valor(suFirma, 'DigestValue');
  const miFirma = valor(nuestra, 'SignatureValue');
  const suFirmaValor = valor(suFirma, 'SignatureValue');

  console.log('\n' + '='.repeat(60));
  console.log('FIRMA DEL DOCUMENTO');
  console.log('='.repeat(60));
  console.log(`resumen del documento: ${miResumen === suResumen ? 'CALZA' : 'NO CALZA'}`);
  if (miResumen !== suResumen) {
    console.log(`  nuestro:   ${miResumen}`);
    console.log(`  proveedor: ${suResumen}`);
    console.log('  → la canonicalización no coincide: es lo primero que hay que mirar.');
    return;
  }
  console.log(`firma:                 ${miFirma === suFirmaValor ? 'CALZA' : 'NO CALZA'}`);
  if (miFirma !== suFirmaValor) {
    console.log(`  nuestra:   ${miFirma.slice(0, 50)}…`);
    console.log(`  proveedor: ${suFirmaValor.slice(0, 50)}…`);
    console.log('  → el resumen calza, así que el problema está en el SignedInfo o en la llave.');
    return;
  }
  const miModulo = valor(nuestra, 'Modulus');
  console.log(`clave pública:         ${miModulo === valor(suFirma, 'Modulus') ? 'CALZA' : 'NO CALZA'}`);
}

/** Los mismos datos del payload, pero en el idioma de nuestro dominio. */
function datosDeOrigen(): DatosDteOrigen {
  return {
    emisor: {
      rut: RUT_EMPRESA,
      razonSocial: 'EMPRESA DE PRUEBA',
      giro: 'MINIMARKET',
      actividadEconomica: [471100],
      direccionOrigen: 'LOS CEREZOS 261',
      comunaOrigen: 'TOME',
      fechaResolucion: '0',
      numeroResolucion: 0,
      codigoSucursalSii: null,
    },
    fechaEmision: DOCUMENTO.fechaEmision,
    receptor: {
      rut: DOCUMENTO.rutReceptor,
      razonSocial: DOCUMENTO.razonSocialReceptor,
      giro: null,
      direccion: null,
      comuna: null,
      ciudad: null,
    },
    totales: { neto: DOCUMENTO.neto, exento: 0, iva: DOCUMENTO.iva, total: DOCUMENTO.montoTotal },
    detalles: [
      {
        numeroLinea: 1,
        nombre: DOCUMENTO.primerItem,
        cantidad: 2,
        precioUnitario: 4200,
        monto: DOCUMENTO.montoTotal,
        exenta: false,
        unidadMedida: 'UN',
      },
    ],
    referencia: null,
  };
}

function payloadParaSimpleApi(): Record<string, unknown> {
  return {
    Documento: {
      Encabezado: {
        IdentificacionDTE: {
          TipoDTE: 39,
          Folio: DOCUMENTO.folio,
          FechaEmision: '2026-08-11',
          IndicadorServicio: 3,
        },
        Emisor: {
          Rut: RUT_EMPRESA,
          RazonSocialBoleta: 'EMPRESA DE PRUEBA',
          GiroBoleta: 'MINIMARKET',
          ActividadEconomica: [471100],
          DireccionOrigen: 'LOS CEREZOS 261',
          ComunaOrigen: 'TOME',
        },
        Receptor: { Rut: DOCUMENTO.rutReceptor, RazonSocial: DOCUMENTO.razonSocialReceptor },
        Totales: {
          MontoNeto: DOCUMENTO.neto,
          IVA: DOCUMENTO.iva,
          TasaIVA: 19,
          MontoTotal: DOCUMENTO.montoTotal,
        },
      },
      Detalles: [
        {
          Nombre: DOCUMENTO.primerItem,
          Cantidad: 2,
          UnidadMedida: 'UN',
          Precio: 4200,
          MontoItem: DOCUMENTO.montoTotal,
        },
      ],
    },
    Certificado: { Rut: RUT_CERTIFICADO, Password: CLAVE_CERTIFICADO },
  };
}

main().catch((error) => {
  console.error('No se pudo comparar:', error instanceof Error ? error.message : error);
  process.exit(1);
});
