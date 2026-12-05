import { Injectable } from '@nestjs/common';
import { MaquinaDelProveedor, MaquinasDelProveedorPort } from '../../domain/ports/maquinas-del-proveedor.port';
import { NoSePuedeCambiarElModoException, NoSePuedeListarException } from '../../pagos.exceptions';

/**
 * TUU no documenta cómo listar las máquinas de un comercio ni cómo pasarlas a
 * modo integrado (developers.tuu.cl/docs/pago-remoto): las dos cosas se hacen
 * en su Espacio de trabajo y en la máquina. La pantalla pide la serie a mano.
 */
@Injectable()
export class TuuMaquinasAdapter implements MaquinasDelProveedorPort {
  listar(): Promise<MaquinaDelProveedor[]> {
    return Promise.reject(new NoSePuedeListarException('TUU'));
  }

  pasarAModoIntegrado(): Promise<void> {
    return Promise.reject(new NoSePuedeCambiarElModoException('TUU'));
  }
}
