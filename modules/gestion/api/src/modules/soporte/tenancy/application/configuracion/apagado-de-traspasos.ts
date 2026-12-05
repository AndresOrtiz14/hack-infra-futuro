import { ConfiguracionTenant } from '../../domain/entities/configuracion-tenant.entity';
import { TraspasosDelLocalPort } from '../ports/traspasos-del-local.port';
import { TraspasosEnCaminoAlApagarException } from '../../tenancy.exceptions';

/**
 * TRASPASOS NO SE APAGA CON MERCADERÍA EN CAMINO (01-12-2026).
 *
 * Con el módulo apagado, las pantallas esconden todo lo de traspasos (la
 * puerta en Stock, lo "en camino" del inventario y el aviso de "por recibir"),
 * así que lo enviado no lo recibe nadie y queda trabado entre los dos locales.
 * Es la regla de cerrar un local con traspasos en camino, para todo el negocio.
 *
 * Igual que `exigirQueFiscalEsteListo`, se llama DESPUÉS de aplicar el cambio
 * al agregado y ANTES de guardar: mira el resultado real y, si rechaza, no
 * quedó nada escrito. Solo mira el APAGADO: guardar la lista con Traspasos
 * encendido no pregunta. (Apagar Stock no lo apaga: mientras Traspasos esté
 * encendido, `conDependencias` deja Stock encendido.)
 */
export async function exigirQueNoHayaTraspasosEnCamino(
  estabaEncendido: boolean,
  configuracion: ConfiguracionTenant,
  traspasos?: TraspasosDelLocalPort,
): Promise<void> {
  if (!estabaEncendido || configuracion.tieneModulo('traspasos') || traspasos === undefined) {
    return;
  }
  const enCamino = await traspasos.enCaminoDelNegocio();
  if (enCamino.length > 0) {
    throw new TraspasosEnCaminoAlApagarException(enCamino);
  }
}
