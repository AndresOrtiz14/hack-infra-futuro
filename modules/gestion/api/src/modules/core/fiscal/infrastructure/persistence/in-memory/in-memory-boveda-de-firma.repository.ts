import { BovedaDeFirmaPort, FirmaGuardada } from '../../../domain/ports/boveda-de-firma.port';

/**
 * La bóveda, en memoria. Para los tests y para la demo local.
 *
 * NO cifra: no tendría sentido, porque la llave estaría en el mismo proceso que
 * el dato. Lo que sí conserva es la regla que importa: lo que no se guardó no
 * aparece, y lo de un certificado no aparece al pedir el de otro.
 */
export class InMemoryBovedaDeFirmaRepository extends BovedaDeFirmaPort {
  private readonly firmas = new Map<string, FirmaGuardada>();

  async guardar(certificadoId: string, firma: FirmaGuardada): Promise<void> {
    this.firmas.set(certificadoId, firma);
  }

  async abrir(certificadoId: string): Promise<FirmaGuardada | null> {
    return this.firmas.get(certificadoId) ?? null;
  }

  async tieneFirma(certificadoId: string): Promise<boolean> {
    return this.firmas.has(certificadoId);
  }
}
