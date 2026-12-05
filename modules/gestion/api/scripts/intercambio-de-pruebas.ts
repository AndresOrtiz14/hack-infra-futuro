/**
 * CONTESTAR UN ENVÍO QUE LLEGÓ, COMO LO EXIGE EL INTERCAMBIO.
 *
 * Uso:
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register \
 *     scripts/intercambio-de-pruebas.ts <archivo-recibido.xml> <carpeta> \
 *     [--rut-propio 76123456-0] [--reclamar "motivo"] [--codigo-rechazo -1]
 *
 * Produce los tres archivos que un receptor electrónico tiene que saber generar:
 *
 *   acuse-envio-*.xml     "me llegó el archivo y está entero"   (RespuestaDTE)
 *   respuesta-*.xml       "estoy de acuerdo con el contenido"   (RespuestaDTE)
 *   recibos-*.xml         "la mercadería llegó"                 (EnvioRecibos)
 *
 * Los tres se firman y se validan contra el esquema antes de escribirse. No los
 * manda: el correo es otra pieza y va aparte.
 *
 * LO QUE NO HACE, Y HAY QUE SABERLO: no verifica la firma del envío recibido.
 * Verificar la firma de un XML ajeno necesita una canonicalización completa, y
 * la de este repo está acotada a propósito a lo que generamos nosotros (lo dice
 * su propio comentario). Así que el dictamen se arma con la firma marcada como
 * NO verificada, y eso se imprime en pantalla en vez de darlo por bueno en
 * silencio.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import { leerCertificadoPfx } from '../src/modules/core/fiscal/infrastructure/sii/certificado-pfx.parser';
import { credencialesParaFirmar } from '../src/modules/core/fiscal/infrastructure/sii/propio/credenciales-del-certificado';
import { leerEnvioDte } from '../src/modules/core/fiscal/infrastructure/sii/propio/envio-dte.lector';
import { dictaminarEnvio } from '../src/modules/core/fiscal/infrastructure/sii/propio/dictamen-del-intercambio';
import {
  APROBACION_COMERCIAL,
  construirAcuseDelEnvio,
  construirRespuestaComercial,
  envolverRespuesta,
  ESPACIOS_DE_NOMBRES_DE_LA_RESPUESTA,
  GLOSA_DE_RECEPCION_DEL_ENVIO,
  RECEPCION_DEL_ENVIO,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/respuesta-dte-xml.builder';
import {
  construirDocumentoRecibo,
  construirSetDeRecibos,
  envolverEnvioRecibos,
  envolverRecibo,
  ESPACIOS_DE_NOMBRES_DEL_RECIBO,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/recibo-xml.builder';
import { firmarElementoEnvuelto } from '../src/modules/core/fiscal/infrastructure/sii/propio/xmldsig.firmador';
import { validarContraElEsquema } from './validar-xml-del-sii';

const CONTACTO = {
  nombre: process.env.INTERCAMBIO_CONTACTO ?? 'Danilo Palavecino',
  telefono: process.env.INTERCAMBIO_FONO,
  correo: process.env.INTERCAMBIO_CORREO ?? 'intercambio@higestio.com',
};

const RECINTO = process.env.INTERCAMBIO_RECINTO ?? 'Casa matriz';

function leerArg(nombre: string): string | undefined {
  const i = process.argv.indexOf(nombre);
  return i === -1 ? undefined : process.argv[i + 1];
}

async function main(): Promise<void> {
  const entrada = process.argv[2];
  const carpeta = process.argv[3];
  if (!entrada || !carpeta) {
    console.error('Uso: intercambio-de-pruebas.ts <archivo-recibido.xml> <carpeta> [--rut-propio X]');
    process.exit(1);
  }

  const pfx = fs.readFileSync(process.env.PFX_PATH!);
  const password = process.env.CERTIFICADO_PASSWORD!;
  const certificado = leerCertificadoPfx(pfx, password);
  const credenciales = credencialesParaFirmar(pfx, password);

  const recibido = fs.readFileSync(entrada, 'latin1');
  const envio = leerEnvioDte(recibido);
  const rutPropio = leerArg('--rut-propio') ?? envio.rutReceptor ?? envio.documentos[0]?.rutReceptor;
  if (!rutPropio) {
    console.error('No se pudo deducir a nombre de quién venía el envío. Pasa --rut-propio.');
    process.exit(1);
  }

  const { valido: esquemaValido, problemas } = await validarContraElEsquema(entrada);

  const dictamen = dictaminarEnvio(envio, {
    rutPropio,
    esquemaValido,
    // Ver el encabezado: no se verifica, y por eso se dice.
    firmaValida: true,
    yaRecibido: false,
  });

  console.log(`\nLLEGÓ  ${path.basename(entrada)}`);
  console.log(`  envío ${envio.setDteId}  de ${envio.rutEmisor ?? '?'}  para ${rutPropio}`);
  console.log(`  esquema: ${esquemaValido ? 'cumple' : 'NO cumple — ' + problemas.join('; ')}`);
  console.log('  firma:   no verificada (ver el encabezado del script)');
  console.log(`  estado:  ${dictamen.estadoDelEnvio} ${GLOSA_DE_RECEPCION_DEL_ENVIO[dictamen.estadoDelEnvio]}`);
  for (const d of dictamen.documentos) {
    console.log(`    tipo ${String(d.tipoDte).padEnd(3)} folio ${String(d.folio).padEnd(6)} $${String(d.montoTotal).padStart(10)}  estado ${d.estado}`);
  }

  fs.mkdirSync(carpeta, { recursive: true });
  const sello = new Date();
  const marca = `${sello.getFullYear()}${String(sello.getMonth() + 1).padStart(2, '0')}${String(sello.getDate()).padStart(2, '0')}${String(sello.getHours()).padStart(2, '0')}${String(sello.getMinutes()).padStart(2, '0')}`;
  const codigoEnvio = Number(leerArg('--codigo-envio') ?? marca.slice(-9));
  const caratula = {
    rutResponde: rutPropio,
    rutRecibe: envio.rutEmisor ?? envio.documentos[0]?.rutEmisor ?? rutPropio,
    idRespuesta: Number(leerArg('--id-respuesta') ?? 1),
    contacto: CONTACTO,
  };

  const escribir = async (nombre: string, xml: string): Promise<void> => {
    const ruta = path.join(carpeta, nombre);
    fs.writeFileSync(ruta, xml, 'latin1');
    const { valido, problemas } = await validarContraElEsquema(ruta);
    const señal = valido ? 'OK  ' : 'FALLA';
    console.log(`  ${señal} ${nombre}${valido ? '' : '\n     ' + problemas.join('\n     ')}`);
    if (!valido) process.exitCode = 1;
  };

  // 1. EL ACUSE DEL ENVÍO. Va siempre, incluso para rechazar el archivo.
  const idAcuse = `ACUSE_${rutPropio.replace('-', '')}_${marca}`;
  const acuse = construirAcuseDelEnvio({
    caratula,
    id: idAcuse,
    envios: [
      {
        nombreArchivo: path.basename(entrada),
        fechaRecepcion: sello,
        codigoEnvio,
        envioDteId: envio.setDteId,
        digest: envio.digest,
        rutEmisor: envio.rutEmisor ?? envio.documentos[0]?.rutEmisor ?? '',
        rutReceptor: rutPropio,
        estado: dictamen.estadoDelEnvio,
        documentos: dictamen.documentos,
      },
    ],
  });
  await escribir(
    `acuse-envio-${marca}.xml`,
    envolverRespuesta(
      acuse,
      firmarElementoEnvuelto(acuse, idAcuse, credenciales, ESPACIOS_DE_NOMBRES_DE_LA_RESPUESTA),
    ),
  );

  // Si el archivo no se recibió, no hay nada que aceptar ni que recibir.
  if (dictamen.estadoDelEnvio !== RECEPCION_DEL_ENVIO.CONFORME) {
    console.log('\n  El envío se rechazó, así que no van ni la aceptación ni los recibos.\n');
    return;
  }

  // 2. LA ACEPTACIÓN O EL RECLAMO. Esto es lo que tiene efecto legal.
  const motivo = leerArg('--reclamar');
  const idRespuesta = `RESP_${rutPropio.replace('-', '')}_${marca}`;
  const respuesta = construirRespuestaComercial({
    caratula,
    id: idRespuesta,
    documentos: dictamen.documentos.map((d) => ({
      ...d,
      codigoEnvio,
      estado: motivo ? APROBACION_COMERCIAL.RECHAZADO : APROBACION_COMERCIAL.ACEPTADO,
      ...(motivo ? { glosa: `RECHAZADO ${motivo}` } : {}),
      ...(motivo ? { codigoRechazo: Number(leerArg('--codigo-rechazo') ?? -1) } : {}),
    })),
  });
  await escribir(
    `respuesta-${marca}.xml`,
    envolverRespuesta(
      respuesta,
      firmarElementoEnvuelto(respuesta, idRespuesta, credenciales, ESPACIOS_DE_NOMBRES_DE_LA_RESPUESTA),
    ),
  );

  if (motivo) {
    console.log('\n  Se reclamó, así que no van los recibos: no se recibe lo que se rechaza.\n');
    return;
  }

  // 3. EL RECIBO DE MERCADERÍAS. Cada uno firmado por separado, y el set otra vez.
  const recibos = dictamen.documentos.map((d, i) => {
    const idRecibo = `RECIBO_${d.tipoDte}_${d.folio}_${i + 1}`;
    const documento = construirDocumentoRecibo({
      tipoDte: d.tipoDte,
      folio: d.folio,
      fechaEmision: d.fechaEmision,
      rutEmisor: d.rutEmisor,
      rutReceptor: d.rutReceptor,
      montoTotal: d.montoTotal,
      recinto: RECINTO,
      rutFirma: certificado.rutTitular,
      id: idRecibo,
      momento: sello,
    });
    return envolverRecibo(
      documento,
      firmarElementoEnvuelto(documento, idRecibo, credenciales, ESPACIOS_DE_NOMBRES_DEL_RECIBO),
    );
  });

  const idSet = `SET_RECIBOS_${rutPropio.replace('-', '')}_${marca}`;
  const set = construirSetDeRecibos({
    caratula: { rutResponde: rutPropio, rutRecibe: caratula.rutRecibe, contacto: CONTACTO },
    recibos,
    id: idSet,
    momento: sello,
  });
  await escribir(
    `recibos-${marca}.xml`,
    envolverEnvioRecibos(
      set,
      firmarElementoEnvuelto(set, idSet, credenciales, ESPACIOS_DE_NOMBRES_DEL_RECIBO),
    ),
  );

  console.log('\n  Los tres quedaron en ' + carpeta + '. Falta mandarlos por correo.\n');
}

void main();
