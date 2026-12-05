import { FoliosDePruebaNoSirvenException } from '../fiscal.exceptions';
import { autorizacionDelCaf, datoDeLaAutorizacion } from './autorizacion-del-caf';

/**
 * El identificador de la llave del SII que firmó el archivo. Es la ÚNICA marca
 * del ambiente que trae un CAF: 100 en certificación, 300 en producción.
 * Comprobado con los archivos reales de GESTIO SPA (certificación, 10 y 11-09)
 * y de don Claudio (producción, 13-09).
 */
export const IDK_DE_CERTIFICACION = '100';
const IDK_DE_PRODUCCION = '300';

const BOLETA = '39';

function rutLimpio(rut: string): string {
  return rut.replace(/\./g, '').trim().toUpperCase();
}

/**
 * LEE UN ARCHIVO DE FOLIOS DE PRUEBA Y DICE SI SIRVE PARA EL SET.
 *
 * Sirve si es de boleta (tipo 39), del ambiente de certificación y del RUT del
 * negocio. Cualquier otra cosa se rechaza con el motivo, y el de producción con
 * un aviso fuerte: esos folios son de verdad y el set los quemaría.
 *
 * Todo se lee de la autorización (`<DA>`), lo único que firmó el SII
 * (01-12-2026): lo de afuera lo pudo agregar cualquiera.
 */
export function leerFoliosDePrueba(xml: string, rutDelNegocio: string): { desde: number; hasta: number } {
  const autorizacion = autorizacionDelCaf(xml) ?? '';
  const dato = (etiqueta: string) => {
    const texto = datoDeLaAutorizacion(autorizacion, etiqueta);
    return texto === '' ? undefined : texto;
  };
  const numero = (etiqueta: string) => {
    const texto = dato(etiqueta);
    return texto !== undefined && /^\d+$/.test(texto) ? texto : undefined;
  };
  const tipo = numero('TD');
  const desde = numero('D');
  const hasta = numero('H');
  const idk = numero('IDK');
  const rut = dato('RE');

  if (tipo === undefined || desde === undefined || hasta === undefined) {
    throw new FoliosDePruebaNoSirvenException('no parece un archivo de folios del SII (le falta el tipo o el rango).');
  }
  if (tipo !== BOLETA) {
    throw new FoliosDePruebaNoSirvenException(`son folios del tipo ${tipo}, y el set usa boleta electrónica (39).`);
  }
  if (idk === IDK_DE_PRODUCCION) {
    throw new FoliosDePruebaNoSirvenException(
      'son folios de PRODUCCIÓN, de verdad, y el set los quemaría. Pídelos en el ambiente de pruebas (maullin).',
    );
  }
  if (idk !== IDK_DE_CERTIFICACION) {
    throw new FoliosDePruebaNoSirvenException('el archivo no dice que sea del ambiente de pruebas del SII.');
  }
  if (rut === undefined || rutLimpio(rut) !== rutLimpio(rutDelNegocio)) {
    throw new FoliosDePruebaNoSirvenException(
      `son folios del RUT ${rut ?? 'desconocido'}, y el negocio emite con el ${rutDelNegocio}.`,
    );
  }
  const d = Number(desde);
  const h = Number(hasta);
  if (h < d) {
    throw new FoliosDePruebaNoSirvenException('el rango de folios viene al revés.');
  }
  return { desde: d, hasta: h };
}
