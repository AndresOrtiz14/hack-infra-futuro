import { esDeUsoInterno, esEanValido, normalizarEan } from '../domain/ean';
import {
  CodigoBarrasRepository,
  RegistroCodigoBarras,
} from '../domain/codigo-barras.repository';

/** Puerto hacia la fuente externa de respaldo (Open Food Facts). */
export abstract class FuenteExternaCodigos {
  abstract buscar(ean: string): Promise<{ nombre: string; marca: string | null } | null>;
}

/**
 * Lookup del diccionario de códigos: primero la base propia (comunidad + cache),
 * y si no está, consulta la fuente externa y CACHEA el resultado para que la
 * próxima consulta sea local. Devuelve null para EAN inválidos o desconocidos.
 */
export class ConsultarCodigoBarrasUseCase {
  constructor(
    private readonly repo: CodigoBarrasRepository,
    private readonly externa: FuenteExternaCodigos,
  ) {}

  async execute(escaneado: string): Promise<RegistroCodigoBarras | null> {
    // El UPC-A de 12 se busca como su EAN-13: es el mismo producto.
    const ean = normalizarEan(escaneado);
    // Un código interno no está en ningún diccionario: es de este negocio.
    if (!esEanValido(ean) || esDeUsoInterno(ean)) {
      return null;
    }
    const local = await this.repo.buscar(ean);
    if (local) {
      return local;
    }
    const remoto = await this.externa.buscar(ean);
    if (!remoto) {
      return null;
    }
    const registro: RegistroCodigoBarras = {
      ean,
      nombre: remoto.nombre,
      marca: remoto.marca,
      fuente: 'off',
      vecesUsado: 0,
    };
    // Si otro negocio lo agregó mientras se le preguntaba a Open Food Facts,
    // queda el suyo: el caché nunca pisa.
    await this.repo.agregarSiFalta(registro);
    return registro;
  }
}
