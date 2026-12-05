/**
 * ¿ESTE DOCUMENTO CUMPLE EL FORMATO DEL SII?
 *
 * Uso:
 *   npx ts-node scripts/validar-xml-del-sii.ts <archivo.xml>
 *
 * Y como función, desde otro script, para no mandar algo que ya se sabe que
 * está mal: ver `validarContraElEsquema`.
 *
 * POR QUÉ EXISTE. El SII rechaza por esquema con un mensaje que no nombra el
 * campo: "extra data at end of complex element". Averiguar cuál es cuesta una
 * vuelta entera contra el ambiente de certificación, diez minutos de espera y
 * los folios que se quemaron en el intento. Cuatro de los siete errores de la
 * certificación de boleta eran de esta clase.
 *
 * El validador local los nombra en un segundo.
 *
 * NO ES EL JUEZ. Comprueba la forma, no el contenido: no sabe si los montos
 * cuadran ni si la firma es válida. Y el esquema publicado a veces se queda
 * atrás del formato real, así que puede marcar cosas que el SII acepta. Si
 * contradice a un documento que el SII ya aceptó, gana el SII. Ver el LEEME de
 * `esquemas-del-sii/`.
 */
import { execFile } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { promisify } from 'node:util';

const ejecutar = promisify(execFile);

const ESQUEMAS = path.join(__dirname, 'esquemas-del-sii');

/**
 * El esquema que corresponde, según lo que sea el documento.
 *
 * La etiqueta se busca ENTERA. Buscarla como texto suelto parecía suficiente
 * hasta que un acuse de recibo, que lleva adentro un campo `<EnvioDTEID>`, se
 * validó contra el esquema de los envíos y volvió con "no matching global
 * declaration": el validador estaba comparando la respuesta contra el esquema
 * equivocado y culpando al archivo.
 */
export function esquemaPara(xml: string): string | null {
  const trae = (etiqueta: string): boolean => new RegExp(`<${etiqueta}[\\s>]`).test(xml);
  if (trae('EnvioBOLETA')) return path.join(ESQUEMAS, 'EnvioBOLETA_v11.xsd');
  if (trae('EnvioDTE')) return path.join(ESQUEMAS, 'EnvioDTE_v10.xsd');
  if (trae('LibroCompraVenta')) return path.join(ESQUEMAS, 'LibroCV_v10.xsd');
  if (trae('LibroGuia')) return path.join(ESQUEMAS, 'LibroGuia_v10.xsd');
  if (trae('RespuestaDTE')) return path.join(ESQUEMAS, 'RespuestaEnvioDTE_v10.xsd');
  if (trae('EnvioRecibos')) return path.join(ESQUEMAS, 'EnvioRecibos_v10.xsd');
  return null;
}

export interface Resultado {
  valido: boolean;
  /** Vacío cuando valida. Un renglón por problema, ya legible. */
  problemas: string[];
}

/**
 * Valida y devuelve los problemas en cristiano.
 *
 * Si `xmllint` no está instalado NO falla: devuelve válido con una advertencia.
 * Esto es una ayuda para no gastar folios, no una barrera: que alguien sin la
 * herramienta no pueda emitir sería peor que no tener la ayuda.
 */
export async function validarContraElEsquema(rutaXml: string): Promise<Resultado> {
  const xml = fs.readFileSync(rutaXml, 'latin1');
  const esquema = esquemaPara(xml);
  if (esquema === null) {
    return { valido: true, problemas: ['no se reconoce el tipo de envío; no se validó'] };
  }

  try {
    await ejecutar('xmllint', ['--noout', '--schema', esquema, rutaXml]);
    return { valido: true, problemas: [] };
  } catch (error) {
    const salida = String((error as { stderr?: string }).stderr ?? '');
    if (salida.includes('command not found') || (error as { code?: string }).code === 'ENOENT') {
      return { valido: true, problemas: ['xmllint no está instalado; no se validó'] };
    }
    // Cada problema viene como "archivo:linea: element X : Schemas validity
    // error : mensaje". Se deja la línea y lo que importa, sin la ruta larga.
    const problemas = salida
      .split('\n')
      .filter((linea) => linea.includes('Schemas validity error'))
      .map((linea) => linea.replace(/^.*?:(\d+): /, 'línea $1: ').replace(' Schemas validity error :', ''))
      .map((linea) => linea.trim());
    return { valido: false, problemas: problemas.length > 0 ? problemas : [salida.trim()] };
  }
}

async function main(): Promise<void> {
  const ruta = process.argv[2];
  if (!ruta) {
    console.error('Uso: validar-xml-del-sii.ts <archivo.xml>');
    process.exit(1);
  }

  const { valido, problemas } = await validarContraElEsquema(ruta);
  if (valido && problemas.length === 0) {
    console.log(`OK  ${path.basename(ruta)} cumple el formato del SII`);
    return;
  }
  if (valido) {
    console.log(`--  ${problemas.join('; ')}`);
    return;
  }

  console.log(`FALLA  ${path.basename(ruta)} no cumple el formato:\n`);
  for (const problema of problemas) console.log(`   ${problema}`);
  console.log('\nOjo: el esquema comprueba la FORMA, no el contenido. Y a veces se queda');
  console.log('atrás del formato real; si el SII ya aceptó algo así, gana el SII.');
  process.exit(1);
}

if (require.main === module) void main();
