import { ClienteRepository } from '../domain/repositories/cliente.repository';

export interface ListarClientesInput {
  /** Si viene en `true`, filtra solo los clientes activos (por defecto, lista todos). */
  soloActivos?: boolean;
}

export interface ClienteResumen {
  id: string;
  nombre: string;
  rut: string | null;
  esConsumidorFinal: boolean;
  activo: boolean;
  /**
   * Contacto y datos de factura.
   *
   * POR QUÉ VIENEN ACÁ: el listado devolvía solo nombre y RUT, así que el
   * formulario de edición abría con esos campos vacíos y al guardar los
   * mandaba vacíos también, borrándole al cliente la dirección, el giro y el
   * teléfono. Además el teléfono no se veía en ninguna pantalla: para llamar a
   * un cliente había que ir a la base de datos.
   */
  direccion: string | null;
  telefono: string | null;
  email: string | null;
  razonSocial: string;
  giro: string | null;
  /** Dirección FISCAL (la de la factura), distinta de la de contacto. */
  direccionFiscal: string | null;
  comuna: string | null;
  ciudad: string | null;
  notas: string;
  /** Hasta cuánto se le fía. `null` = sin tope. */
  topeFiado: number | null;
  /** La casilla donde recibe sus facturas electrónicas. `null` si no está cargada. */
  correoIntercambio: string | null;
}

/** Un solo lugar arma el resumen, para que el listado y el detalle no se separen. */
export function resumenDe(c: {
  id: { toString(): string };
  nombre: string;
  rut: { valor: string } | null;
  esConsumidorFinal: boolean;
  activo: boolean;
  datosContacto: { direccion: string | null; telefono: string | null; email: { valor: string } | null };
  razonSocial: string;
  giro: string | null;
  direccion: string | null;
  comuna: string | null;
  ciudad: string | null;
  notas: string;
  topeFiado: number | null;
  correoIntercambio?: { valor: string } | null;
}): ClienteResumen {
  return {
    id: c.id.toString(),
    nombre: c.nombre,
    rut: c.rut ? c.rut.valor : null,
    esConsumidorFinal: c.esConsumidorFinal,
    activo: c.activo,
    direccion: c.datosContacto.direccion,
    telefono: c.datosContacto.telefono,
    email: c.datosContacto.email ? c.datosContacto.email.valor : null,
    razonSocial: c.razonSocial,
    giro: c.giro,
    topeFiado: c.topeFiado,
    direccionFiscal: c.direccion,
    comuna: c.comuna,
    ciudad: c.ciudad,
    notas: c.notas,
    correoIntercambio: c.correoIntercambio ? c.correoIntercambio.valor : null,
  };
}

/** Lista la cartera de clientes del tenant (para selectores/listados de la UI). */
export class ListarClientesUseCase {
  constructor(private readonly clientes: ClienteRepository) {}

  async execute(input: ListarClientesInput = {}): Promise<ClienteResumen[]> {
    const clientes = await this.clientes.listar();
    const filtrados = input.soloActivos ? clientes.filter((c) => c.activo) : clientes;
    return filtrados.map((c) => resumenDe(c));
  }
}
