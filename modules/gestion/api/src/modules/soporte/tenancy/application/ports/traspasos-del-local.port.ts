/** Un traspaso que va en camino, como lo nombra el mensaje del cierre. */
export interface TraspasoEnCamino {
  numero: number;
  origen: string | null;
  destino: string | null;
}

/**
 * LOS TRASPASOS EN CAMINO HACIA UN LOCAL O DESDE ÉL (19-10-2026). Lo pregunta
 * el cierre del local: cerrarlo con mercadería en camino la deja sin dónde
 * llegar (el destino cerrado no la puede recibir) o sin a dónde volver.
 *
 * Es un puerto porque tenancy no conoce el inventario: lo cumple un adapter.
 */
export abstract class TraspasosDelLocalPort {
  abstract enCamino(sucursalId: string): Promise<TraspasoEnCamino[]>;

  /**
   * Los de todo el negocio, de cualquier local a cualquier otro (01-12-2026).
   * Lo pregunta apagar el módulo Traspasos: con el módulo apagado las
   * pantallas esconden lo que va en camino y nadie lo recibe.
   */
  abstract enCaminoDelNegocio(): Promise<TraspasoEnCamino[]>;
}
