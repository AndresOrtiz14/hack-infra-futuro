import { Injectable } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import { EstadoDelSet, SetDePruebasPort } from '../../domain/ports/set-de-pruebas.port';

/** Un número de seguimiento con la forma de los del canal viejo: diez dígitos. */
function seguimiento(): string {
  return String(randomInt(1_000_000_000, 9_999_999_999));
}

/**
 * EL SET DE PRUEBAS SIMULADO, para desarrollo y para las pruebas: con
 * `FISCAL_MODO` simulado no se le habla al SII, tampoco para el set. El SII de
 * mentira recibe todo y lo acepta entero, que es el camino que se quiere poder
 * recorrer en la pantalla sin credenciales reales.
 */
@Injectable()
export class SetDePruebasSimuladoAdapter implements SetDePruebasPort {
  emitir(): Promise<{ trackId: string }> {
    return Promise.resolve({ trackId: seguimiento() });
  }

  consultar(): Promise<EstadoDelSet> {
    return Promise.resolve({ estado: 'EPR', glosa: 'Envío procesado', aceptados: 5, rechazados: 0, reparos: 0 });
  }

  enviarReporte(): Promise<{ trackId: string }> {
    return Promise.resolve({ trackId: seguimiento() });
  }
}
