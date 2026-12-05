import { SucursalRepository } from '../../domain/repositories/sucursal.repository';

export interface SucursalResumen {
  id: string;
  nombre: string;
  codigoSii: string | null;
  direccion: string | null;
  comuna: string | null;
  horaDeCierre: string | null;
  /** El local donde quedó parado todo lo anterior a las sucursales. No se cierra. */
  esCasaMatriz: boolean;
  activa: boolean;
}

/** Los locales del negocio. Incluye los cerrados: la pantalla los muestra para reabrirlos. */
export class ListarSucursalesUseCase {
  constructor(private readonly sucursales: SucursalRepository) {}

  async execute(opts?: { soloActivas?: boolean }): Promise<SucursalResumen[]> {
    const lista = opts?.soloActivas
      ? await this.sucursales.listarActivas()
      : await this.sucursales.listar();
    return lista.map((s) => ({
      id: s.id.toString(),
      nombre: s.nombre,
      codigoSii: s.codigoSii,
      direccion: s.direccion,
      comuna: s.comuna,
      horaDeCierre: s.horaDeCierre,
      esCasaMatriz: s.esCasaMatriz,
      activa: s.activa,
    }));
  }
}
