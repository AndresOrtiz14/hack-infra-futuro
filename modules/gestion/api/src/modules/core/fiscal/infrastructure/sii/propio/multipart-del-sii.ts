import { randomBytes } from 'node:crypto';

/**
 * EL FORMULARIO DE SUBIDA DEL SII, ARMADO A MANO Y ENTERO EN MEMORIA.
 *
 * Los dos canales del SII (el CGI viejo de factura y el REST de boleta) reciben
 * el XML como un `multipart/form-data`. La tentación es usar el `FormData` que
 * ya trae Node y dejar que `fetch` lo arme solo. NO SIRVE, y falla de la peor
 * manera posible: mintiendo sobre la causa.
 *
 * Con `FormData`, `fetch` manda el cuerpo como flujo y con
 * `Transfer-Encoding: chunked`, sin declarar cuánto pesa. El CGI del SII es de
 * los que leen `CONTENT_LENGTH` y sacan esa cantidad de bytes de la entrada: si
 * no viene, lee de menos y se queda con el archivo cortado. Entonces contesta
 * STATUS 7, "el esquema del archivo es inválido", apuntando siempre a la ÚLTIMA
 * línea del documento. Y uno se va a revisar el XML, que está perfecto.
 *
 * Medido contra el ambiente de certificación el 09-09-2026 con el mismo archivo
 * de 4.539 bytes, sin cambiarle un byte:
 *
 *   FormData nativo    -> STATUS 7, "Linea:22 XML document structures must
 *                         start and end within the same entity"
 *   armado acá         -> STATUS 0, track 0258129474
 *
 * Y no es el largo de las líneas: cortando la firma en líneas de 64 el mismo
 * envío falló igual, ahora en la línea 72. Siempre la última: es el final del
 * archivo lo que no llega.
 *
 * Por eso esto devuelve un Buffer completo y su `Content-Type` con el separador
 * adentro. Un Buffer tiene largo conocido, así que `fetch` manda
 * `Content-Length` y el SII lee todo.
 */
export interface CuerpoMultipart {
  /** El cuerpo entero, ya en bytes. Va tal cual como `body` del fetch. */
  bytes: Buffer;
  /** Con el separador adentro: hay que ponerlo a mano en los encabezados. */
  contentType: string;
}

/**
 * El separador con la forma que usa `form-data`, la librería que el propio SII
 * recomienda en el anexo 4 de `envio.pdf`: veintiséis guiones y veinticuatro
 * dígitos. La forma importa porque el separador de Node
 * (`----formdata-undici-...`) lleva guiones en el medio, y este canal es lo
 * bastante viejo como para no querer averiguar si eso le molesta.
 */
function separador(): string {
  const digitos = Array.from(randomBytes(24), (byte) => byte % 10).join('');
  return `--------------------------${digitos}`;
}

/**
 * Arma el formulario. Los campos de texto van primero y el archivo al final,
 * que es el orden en el que el SII lo acepta.
 *
 * Todo se escribe en `latin1` a propósito: el XML ya viene en ISO-8859-1 porque
 * así se firmó, y reconvertirlo invalidaría la firma.
 */
export function armarMultipart(
  campos: Record<string, string>,
  archivo: { campo: string; nombre: string; bytes: Buffer; tipo: string },
): CuerpoMultipart {
  const linea = separador();
  const partes: Buffer[] = [];

  for (const [nombre, valor] of Object.entries(campos)) {
    partes.push(
      Buffer.from(
        `--${linea}\r\nContent-Disposition: form-data; name="${nombre}"\r\n\r\n${valor}\r\n`,
        'latin1',
      ),
    );
  }

  partes.push(
    Buffer.from(
      `--${linea}\r\nContent-Disposition: form-data; name="${archivo.campo}"; ` +
        `filename="${archivo.nombre}"\r\nContent-Type: ${archivo.tipo}\r\n\r\n`,
      'latin1',
    ),
  );
  partes.push(archivo.bytes);
  partes.push(Buffer.from(`\r\n--${linea}--\r\n`, 'latin1'));

  return {
    bytes: Buffer.concat(partes),
    contentType: `multipart/form-data; boundary=${linea}`,
  };
}
