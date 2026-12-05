import { Rut } from '@shared/domain/value-objects/rut.vo';
import { Proveedor } from '../../domain/entities/proveedor.entity';
import { DocumentoDelProveedor } from '../../domain/factura-del-proveedor/documento-del-proveedor';
import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';
import { CodigoTipoDocumentoCompra } from '../../domain/value-objects/tipo-documento-compra.vo';
import {
  DocumentoNoSeCargaDesdeXmlException,
  FacturaANombreDeOtroException,
  FacturaNoEstaEnElXmlException,
} from '../../compras.exceptions';

/**
 * LO QUE COMPARTEN LEER Y CARGAR LA FACTURA DEL PROVEEDOR.
 *
 * Leer muestra la factura y dice si se puede cargar; cargar la carga. Las dos
 * tienen que decidir EXACTAMENTE lo mismo: si la pantalla dice "lista para
 * confirmar" y el servidor después la rechaza por otra regla, la persona queda
 * sin entender qué pasó. Por eso las reglas viven acá una sola vez.
 */

const NOMBRES: Readonly<Record<number, string>> = {
  33: 'Factura electrónica',
  34: 'Factura exenta',
  46: 'Factura de compra',
  52: 'Guía de despacho',
  56: 'Nota de débito',
  61: 'Nota de crédito',
  39: 'Boleta',
  41: 'Boleta exenta',
};

/** Entran solas la factura, la factura exenta y la nota de crédito. */
const SE_CARGAN = new Set([33, 34, 61]);

/**
 * Qué hacer con lo que todavía no entra solo. Cada papel tiene su salida, y
 * "cárgala a mano" no sirve para una nota de crédito: a mano no hay dónde.
 */
const QUE_HACER: Readonly<Record<number, string>> = {
  56: 'Las notas de débito todavía no se cargan solas.',
  52: 'Las guías de despacho todavía no se cargan solas. Cuando llegue la factura de esa guía, sube su XML.',
};

/** Con qué papel queda la compra: la exenta tiene su propia numeración. */
export function tipoDeCompra(tipoDte: number): CodigoTipoDocumentoCompra {
  if (tipoDte === 61) return 'nota_credito';
  return tipoDte === 34 ? 'factura_exenta' : 'factura';
}

/**
 * LA FACTURA QUE CORRIGE UNA NOTA DE CRÉDITO, según su `<Referencia>`: la
 * primera que apunta a una factura (33) o factura exenta (34) con folio. Y si
 * la nota devuelve mercadería: `CodRef` 3 es "corrige montos" (una rebaja de
 * precio, la mercadería se queda); 1 (anula) y el resto se toman como
 * devolución. La pantalla deja cambiarlo.
 */
export function referenciaDeLaNota(documento: DocumentoDelProveedor): {
  tipo: CodigoTipoDocumentoCompra;
  folio: string;
  devuelveMercaderia: boolean;
  razon: string | null;
} | null {
  if (documento.tipoDte !== 61) return null;
  const ref = documento.referencias.find((r) => (r.tipoDocumento === '33' || r.tipoDocumento === '34') && r.folio);
  if (ref === undefined || ref.folio === null) return null;
  return {
    tipo: ref.tipoDocumento === '34' ? 'factura_exenta' : 'factura',
    folio: ref.folio.trim(),
    devuelveMercaderia: ref.codigo !== 3,
    razon: ref.razon,
  };
}

/**
 * SI LA NOTA DE CRÉDITO SACA MERCADERÍA, CUANDO NADIE LO DIJO (auditoría del
 * 12-11-2026). Con su factura cargada, manda lo que dice la referencia: "corrige
 * montos" (CodRef 3) es una rebaja de precio y el resto devuelve. SIN su factura
 * —nunca se cargó, o se anuló y su mercadería ya salió del stock— no se saca
 * nada: antes salía igual, y la nota de una compra anulada sacaba la misma
 * mercadería por segunda vez. Si de verdad se devolvió, la persona lo marca.
 */
export function devuelveMercaderiaPorDefecto(
  referencia: ReturnType<typeof referenciaDeLaNota>,
  conSuFactura: boolean,
): boolean {
  if (!conSuFactura) return false;
  return referencia?.devuelveMercaderia ?? true;
}

export interface ProveedorDeLaFactura {
  proveedor: Proveedor | null;
  /** Se encontró por el nombre y no tiene RUT: al confirmar se le pone el de la factura. */
  sinRut: boolean;
}

/**
 * A QUIÉN LE ESTÁS COMPRANDO.
 *
 * Primero por el RUT. Si no hay nadie con ese RUT, se busca entre los
 * proveedores que se cargaron SIN RUT uno que se llame igual que la factura
 * (sin contar el "Ltda." ni el "SpA"). Sin esto, el proveedor anotado a mano
 * como "Distribuidora del Sur" y la factura de "DISTRIBUIDORA DEL SUR LTDA" eran
 * dos proveedores distintos, y la compra que ya se había cargado a mano no se
 * veía: la misma mercadería podía entrar dos veces.
 *
 * Solo si hay UNO: con dos parecidos no se adivina, se crea uno nuevo.
 */
export async function buscarProveedorDeLaFactura(
  proveedores: ProveedorRepository,
  emisor: { rut: string; razonSocial: string },
): Promise<ProveedorDeLaFactura> {
  const rut = rutValido(emisor.rut);
  if (rut === null) return { proveedor: null, sinRut: false };

  const porRut = await proveedores.buscarPorRut(rut);
  if (porRut !== null) return { proveedor: porRut, sinRut: false };

  const buscado = nombreBase(emisor.razonSocial);
  if (buscado === '') return { proveedor: null, sinRut: false };
  const parecidos = (await proveedores.listarTodos()).filter(
    (p) => p.rut === null && nombreBase(p.nombre) === buscado,
  );
  return parecidos.length === 1
    ? { proveedor: parecidos[0], sinRut: true }
    : { proveedor: null, sinRut: false };
}

const FORMAS_LEGALES = new Set([
  'LTDA', 'LIMITADA', 'SPA', 'SA', 'S', 'A', 'EIRL', 'E', 'I', 'R', 'L', 'CIA', 'COMPANIA', 'Y', 'SOCIEDAD',
]);

/** El nombre sin acentos, signos ni forma legal: "Distribuidora del Sur Ltda." → "DISTRIBUIDORA DEL SUR". */
function nombreBase(nombre: string): string {
  return nombre
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .split(' ')
    .filter((t) => t !== '' && !FORMAS_LEGALES.has(t))
    .join(' ');
}

export function nombreDelDocumento(tipoDte: number): string {
  return NOMBRES[tipoDte] ?? `Documento tipo ${tipoDte}`;
}

/**
 * Lanza si la factura no se puede cargar: no es una factura, o viene a nombre
 * de otro. Lo de "ya está cargada" no va acá porque necesita al proveedor.
 */
export function asegurarQueSePuedeCargar(
  documento: DocumentoDelProveedor,
  rutDelNegocio: string | null,
): void {
  if (!SE_CARGAN.has(documento.tipoDte)) {
    throw new DocumentoNoSeCargaDesdeXmlException(
      QUE_HACER[documento.tipoDte] ??
        `${nombreDelDocumento(documento.tipoDte)}: este documento no se carga como compra.`,
    );
  }
  if (rutDelNegocio !== null && !mismoRut(documento.receptor.rut, rutDelNegocio)) {
    throw new FacturaANombreDeOtroException(formatearRut(documento.receptor.rut));
  }
}

export function buscarDocumento(
  documentos: DocumentoDelProveedor[],
  cual: { tipoDte: number; folio: number; rutEmisor: string },
): DocumentoDelProveedor {
  const documento = documentos.find(
    (d) => d.tipoDte === cual.tipoDte && d.folio === cual.folio && mismoRut(d.emisor.rut, cual.rutEmisor),
  );
  if (documento === undefined) throw new FacturaNoEstaEnElXmlException(cual.folio);
  return documento;
}

/** El RUT como lo entiende el sistema, o null si no es un RUT válido. */
export function rutValido(texto: string): Rut | null {
  try {
    return Rut.crear(texto);
  } catch {
    return null;
  }
}

export function mismoRut(a: string, b: string): boolean {
  const ra = rutValido(a);
  const rb = rutValido(b);
  if (ra !== null && rb !== null) return ra.valor === rb.valor;
  return limpiarRut(a) === limpiarRut(b);
}

export function formatearRut(texto: string): string {
  return rutValido(texto)?.formateado ?? texto;
}

/**
 * El día de la factura, al mediodía local: igual que las fechas que manda la
 * pantalla, para que ningún corrimiento de zona horaria la cambie de día.
 */
export function fechaDelDocumento(documento: DocumentoDelProveedor, hoy: Date): Date {
  const partes = /^(\d{4})-(\d{2})-(\d{2})/.exec(documento.fechaEmision);
  if (partes === null) return hoy;
  return new Date(Number(partes[1]), Number(partes[2]) - 1, Number(partes[3]), 12, 0, 0, 0);
}

function limpiarRut(texto: string): string {
  return texto.replace(/[^0-9kK]/g, '').toUpperCase();
}
