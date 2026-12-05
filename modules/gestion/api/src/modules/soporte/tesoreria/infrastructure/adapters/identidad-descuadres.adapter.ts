import { Injectable } from '@nestjs/common';
import { NombresDeUsuariosQuery } from '../../../identidad/infrastructure/persistence/typeorm/nombres-de-usuarios.query';
import {
  DescuadreDeUnaPersona,
  HistorialDeDescuadresPort,
} from '../../application/ports/descuadre-por-persona.port';
import { DescuadrePorPersonaQuery } from '../persistence/typeorm/descuadre-por-persona.query';

/**
 * Junta las dos mitades: los descuadres salen de tesorería y el NOMBRE de
 * identidad. Mismo patrón que el historial de cierres: dos consultas en lote.
 *
 * Al usuario borrado de la base se lo deja fuera en vez de mostrarlo como un
 * uuid: una tabla que dice "a3f9-... acumula $12.000 de faltante" no le sirve
 * a nadie.
 */
@Injectable()
export class IdentidadDescuadresAdapter implements HistorialDeDescuadresPort {
  constructor(
    private readonly descuadres: DescuadrePorPersonaQuery,
    private readonly usuarios: NombresDeUsuariosQuery,
  ) {}

  async porPersona(dias: number): Promise<DescuadreDeUnaPersona[]> {
    const filas = await this.descuadres.porUsuario(dias);
    const nombres = await this.usuarios.nombresDe(filas.map((f) => f.usuarioId));
    return filas
      .map((f) => ({ nombre: nombres.get(f.usuarioId), fila: f }))
      .filter((x): x is { nombre: string; fila: (typeof filas)[number] } => Boolean(x.nombre))
      .map(({ nombre, fila }) => ({
        persona: nombre,
        cierres: fila.cierres,
        cuadraron: fila.cuadraron,
        descuadreTotal: fila.descuadreTotal,
        peorFaltante: fila.peorFaltante,
        porMedio: {
          efectivo: { descuadreTotal: fila.descuadreTotal, peorFaltante: fila.peorFaltante },
          tarjeta: fila.tarjeta,
          transferencia: fila.transferencia,
        },
      }));
  }
}
