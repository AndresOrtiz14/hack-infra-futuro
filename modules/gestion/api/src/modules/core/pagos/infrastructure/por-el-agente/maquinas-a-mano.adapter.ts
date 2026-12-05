import {
  MaquinaDelProveedor,
  MaquinasDelProveedorPort,
} from '../../domain/ports/maquinas-del-proveedor.port';
import { NoSePuedeCambiarElModoException, NoSePuedeListarException } from '../../pagos.exceptions';

/**
 * Las máquinas que cobran por el agente no tienen una cuenta que listar: Getnet
 * se agrega con su IP en el wifi del local y Transbank con su puerto en el
 * computador. El modo integrado lo deja puesto el ejecutivo de cada marca.
 */
export class MaquinasAManoAdapter implements MaquinasDelProveedorPort {
  constructor(private readonly marca: string) {}

  listar(): Promise<MaquinaDelProveedor[]> {
    return Promise.reject(new NoSePuedeListarException(this.marca));
  }

  pasarAModoIntegrado(): Promise<void> {
    return Promise.reject(new NoSePuedeCambiarElModoException(this.marca));
  }
}
