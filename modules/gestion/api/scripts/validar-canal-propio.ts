/**
 * ¿EL CANAL PROPIO HABLA DE VERDAD CON EL SII?
 *
 * Uso:
 *   npx ts-node -r dotenv/config -r tsconfig-paths/register scripts/validar-canal-propio.ts
 *
 * Es la ETAPA 3 del plan de emisión propia, convertida en un comando: se corre
 * el día que llega la autorización del SII (o cada vez que algo huela raro) y
 * responde, en orden, las cuatro preguntas que separan "el código está listo"
 * de "podemos emitir":
 *
 *   1. El certificado se abre y de quién es.
 *   2. Los datos del emisor están completos.
 *   3. Los DOS tokens del SII salen de verdad (canal REST de boleta y canal
 *      SOAP de factura: no comparten nada y el del uno no sirve en el otro).
 *   4. El chequeo 0.1 del plan: la empresa está HABILITADA en el ambiente de
 *      certificación. Se responde subiendo un RCOF sin ventas de ayer, firmado
 *      de verdad — si el SII contesta STATUS 1 o 6, el bloqueo es un trámite de
 *      habilitación y NO un problema de código, y el resto del plan se detiene
 *      ahí. Es inofensivo: certificación no tiene valor tributario.
 *
 * SIEMPRE corre contra CERTIFICACIÓN (maullin), diga lo que diga el resto del
 * entorno: este script existe para probar, no para emitir.
 *
 * NUNCA imprime la contraseña ni las llaves: solo dice si están y qué hacer.
 */
import * as fs from 'node:fs';
import { leerCertificadoPfx } from '../src/modules/core/fiscal/infrastructure/sii/certificado-pfx.parser';
import { credencialesParaFirmar } from '../src/modules/core/fiscal/infrastructure/sii/propio/credenciales-del-certificado';
import {
  obtenerToken,
  servidorDelSii,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/autenticacion-sii';
import {
  obtenerTokenDeFactura,
  servidorDeFactura,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/autenticacion-factura-sii';
import {
  subirArchivoAlSii,
  esProblemaDeHabilitacion,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/upload-factura-sii';
import {
  construirDocumentoConsumoFolios,
  envolverConsumoFolios,
  identificadorDelConsumo,
  resumenSinVentas,
  ESPACIOS_DE_NOMBRES_DEL_CONSUMO,
} from '../src/modules/core/fiscal/infrastructure/sii/propio/rcof-xml.builder';
import { firmarElementoEnvuelto } from '../src/modules/core/fiscal/infrastructure/sii/propio/xmldsig.firmador';
import { diaChileno } from '../src/shared/domain/dia-chileno';
import { AmbienteSii } from '../src/modules/core/fiscal/domain/value-objects/ambiente-sii.vo';
import { EnvioRechazadoPorElSiiException } from '@modules/fiscal/fiscal.exceptions';

let seDetiene = false;

function bien(titulo: string, detalle = ''): void {
  console.log(`  OK    ${titulo}${detalle ? ` — ${detalle}` : ''}`);
}

function falta(titulo: string, comoSeArregla: string): void {
  seDetiene = true;
  console.log(`  FALTA ${titulo}`);
  console.log(`        ${comoSeArregla}`);
}

function leerPfx(): { pfx: Buffer; password: string } | null {
  const password = process.env.CERTIFICADO_PASSWORD;
  if (!password) {
    falta('CERTIFICADO_PASSWORD', 'La contraseña del .pfx, en el .env.');
    return null;
  }
  if (process.env.PFX_BASE64) {
    return { pfx: Buffer.from(process.env.PFX_BASE64, 'base64'), password };
  }
  const ruta = process.env.PFX_PATH;
  if (!ruta) {
    falta('PFX_PATH o PFX_BASE64', 'La ruta al certificado .pfx (o su base64), en el .env.');
    return null;
  }
  if (!fs.existsSync(ruta)) {
    falta('PFX_PATH', `No existe el archivo ${ruta}.`);
    return null;
  }
  return { pfx: fs.readFileSync(ruta), password };
}

async function main(): Promise<void> {
  console.log('\nVALIDACIÓN DEL CANAL PROPIO — siempre contra CERTIFICACIÓN (maullin)');

  // 1. El certificado
  console.log('\n1. El certificado digital');
  const archivo = leerPfx();
  if (!archivo) {
    return terminar();
  }
  let rutFirmante: string;
  try {
    const datos = leerCertificadoPfx(archivo.pfx, archivo.password);
    rutFirmante = datos.rutTitular;
    bien('el certificado se abre', `firma ${datos.rutTitular}, vence ${datos.validoHasta.toISOString().slice(0, 10)}`);
    if (datos.validoHasta < new Date()) {
      falta('vigencia', 'El certificado está VENCIDO: hay que renovarlo antes de seguir.');
      return terminar();
    }
  } catch (error) {
    falta('el certificado no se abre', `Revisa la contraseña. Detalle: ${error instanceof Error ? error.message : error}`);
    return terminar();
  }

  // 2. Los datos del emisor
  console.log('\n2. Los datos del emisor (RUT de la empresa que emite)');
  const rutEmpresa = process.env.EMISOR_RUT;
  const fechaResolucion = process.env.EMISOR_FECHA_RESOLUCION ?? '';
  const numeroResolucion = Number(process.env.EMISOR_NUMERO_RESOLUCION ?? '0');
  if (!rutEmpresa) {
    falta('EMISOR_RUT', 'El RUT de la empresa, con guion y DV, en el .env.');
    return terminar();
  }
  bien('EMISOR_RUT', rutEmpresa);
  if (!fechaResolucion) {
    bien('EMISOR_FECHA_RESOLUCION ausente', 'para el chequeo de habilitación alcanza; cargala antes de emitir documentos');
  }

  const credenciales = credencialesParaFirmar(archivo.pfx, archivo.password);
  const ambiente = AmbienteSii.CERTIFICACION;

  // 3a. Token del canal REST de boleta
  console.log('\n3. Los dos tokens del SII');
  try {
    const token = await obtenerToken(credenciales, servidorDelSii(ambiente));
    bien('canal de BOLETA (REST)', `token de ${token.length} caracteres`);
  } catch (error) {
    falta('canal de BOLETA (REST)', motivo(error, 'El SII no reconoció el certificado en el canal REST.'));
  }

  // 3b. Token del canal SOAP de factura
  let tokenFactura: string | null = null;
  try {
    tokenFactura = await obtenerTokenDeFactura(credenciales, servidorDeFactura(ambiente));
    bien('canal de FACTURA (SOAP)', `token de ${tokenFactura.length} caracteres`);
  } catch (error) {
    falta('canal de FACTURA (SOAP)', motivo(error, 'El SII no reconoció el certificado en el canal viejo.'));
  }
  if (!tokenFactura) {
    return terminar();
  }

  // 4. Chequeo 0.1: habilitación de la empresa en certificación
  console.log('\n4. La habilitación de la empresa (chequeo 0.1 del plan)');
  const ayer = diaChileno(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const momento = new Date();
  const id = identificadorDelConsumo(rutEmpresa, ayer, momento);
  const documento = construirDocumentoConsumoFolios({
    rutEmisor: rutEmpresa,
    rutEnvia: rutFirmante,
    fechaResolucion: fechaResolucion || '2020-01-01',
    numeroResolucion,
    dia: ayer,
    secuenciaDeEnvio: 1,
    momento,
    id,
    resumenes: [resumenSinVentas(39)],
  });
  const xml = envolverConsumoFolios(
    documento,
    firmarElementoEnvuelto(documento, id, credenciales, ESPACIOS_DE_NOMBRES_DEL_CONSUMO),
  );

  try {
    const trackId = await subirArchivoAlSii(
      { nombre: `RCOF_validacion_${ayer}.xml`, xml },
      { rutEmpresa, rutFirmante },
      tokenFactura,
      servidorDeFactura(ambiente),
    );
    bien('la empresa está HABILITADA en certificación', `el SII recibió el archivo, track ${trackId}`);
    console.log('\nTODO LISTO: el canal propio habla con el SII y la empresa está habilitada.');
    console.log('Siguiente paso del plan: pedir el set de pruebas (?SET=1) y LEER EL CORREO.');
  } catch (error) {
    if (error instanceof EnvioRechazadoPorElSiiException && /habilitar|permiso|autorizada/i.test(error.message)) {
      falta(
        'habilitación de la empresa',
        'El SII contestó que la empresa o el firmante no están habilitados (STATUS 1 o 6). ' +
          'NO es un problema de código: es la postulación al ambiente de certificación. ' +
          'El plan se detiene acá hasta resolver ese trámite.',
      );
    } else {
      falta('el upload a maullin', motivo(error, 'El SII rechazó el archivo de prueba.'));
    }
  }

  terminar();
}

function motivo(error: unknown, contexto: string): string {
  return `${contexto} Detalle: ${error instanceof Error ? error.message : String(error)}`;
}

function terminar(): void {
  if (seDetiene) {
    console.log('\nHay pasos pendientes: resolvelos EN ORDEN, que los de abajo dependen de los de arriba.\n');
    process.exitCode = 1;
  } else {
    console.log('');
  }
}

void main();
