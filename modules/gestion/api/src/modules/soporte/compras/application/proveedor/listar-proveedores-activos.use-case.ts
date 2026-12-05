import { ProveedorRepository } from '../../domain/repositories/proveedor.repository';

export interface ProveedorListItem {
  id: string;
  nombre: string;
  rut: string | null;
  activo: boolean;
  /**
   * El contacto viaja en el LISTADO a propósito, aunque no se muestre entero en
   * la tabla: `ActualizarProveedor` reemplaza la ficha completa, así que la
   * pantalla de edición necesita los datos que ya estaban para no borrarlos al
   * guardar. Es exactamente el bug que tuvo la ficha de clientes: se corregía el
   * nombre y se perdía el teléfono.
   */
  telefono: string | null;
  email: string | null;
  notas: string | null;
}

export interface ListarProveedoresOpciones {
  /**
   * También los quitados, con `activo: false`. Por defecto no: la lista de
   * siempre (y el selector de la factura) sigue mostrando solo a quién se le
   * compra hoy.
   */
  incluirQuitados?: boolean;
}

export class ListarProveedoresActivosUseCase {
  constructor(private readonly proveedores: ProveedorRepository) {}

  async execute(opciones: ListarProveedoresOpciones = {}): Promise<ProveedorListItem[]> {
    const proveedores = opciones.incluirQuitados
      ? await this.proveedores.listarTodos()
      : await this.proveedores.listarActivos();
    // Vacío se normaliza a `null`: el VO guarda '' cuando no hay dato, y un
    // input controlado con '' o con null se comporta igual, pero la ausencia
    // dicha explícitamente es más fácil de leer del otro lado.
    const oNull = (valor: string | undefined) =>
      valor === undefined || valor.trim() === '' ? null : valor;
    return proveedores.map((p) => ({
      id: p.id.toString(),
      nombre: p.nombre,
      rut: p.rut ? p.rut.valor : null,
      activo: p.activo,
      telefono: oNull(p.datosContacto?.telefono),
      email: p.datosContacto?.email?.valor ?? null,
      notas: oNull(p.datosContacto?.notas),
    }));
  }
}
