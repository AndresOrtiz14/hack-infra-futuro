import { esDeUsoInterno, esEanValido, normalizarEan } from '../domain/ean';
import { CodigoBarrasRepository } from '../domain/codigo-barras.repository';

export interface RegistrarCodigoBarrasInput {
  ean: string;
  nombre: string;
  marca?: string | null;
}

/**
 * Alimenta la base comunitaria: cuando un tenant crea un producto con un EAN
 * válido que el diccionario no conoce, ese nombre queda disponible para todos.
 *
 * Si el EAN ya está, venga de donde venga, SOLO se cuenta el uso: el nombre que
 * ven los demás no lo cambia ningún negocio. Antes la comunidad pisaba a Open
 * Food Facts, y como el diccionario se sembró casi entero desde ahí, cualquier
 * negocio con Inventario o Ventas podía reescribir lo que los demás veían al
 * escanear un producto.
 */
export class RegistrarCodigoBarrasUseCase {
  constructor(private readonly repo: CodigoBarrasRepository) {}

  async execute(input: RegistrarCodigoBarrasInput): Promise<void> {
    const nombre = input.nombre.trim();
    const ean = normalizarEan(input.ean);
    // Silencioso: un código interno, de la balanza o basura no es un error del
    // usuario, pero tampoco es algo que los otros negocios puedan usar.
    if (!esEanValido(ean) || esDeUsoInterno(ean) || nombre.length < 2) {
      return;
    }
    const existente = await this.repo.buscar(ean);
    if (!existente) {
      await this.repo.agregarSiFalta({
        ean,
        nombre,
        marca: input.marca?.trim() || null,
        fuente: 'comunidad',
        vecesUsado: 1,
      });
      return;
    }
    await this.repo.contarUso(ean);
  }
}
