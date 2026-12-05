import { normalizarEntidad } from '../../domain/entities/registro-auditoria.entity';
import { RegistroAuditoriaRepository } from '../../domain/repositories/registro-auditoria.repository';
import { NombresDeLocalesPort } from '../ports/nombres-de-locales.port';
import { aDtos, RegistroAuditoriaDTO } from './registro-auditoria.dto';

export type { RegistroAuditoriaDTO } from './registro-auditoria.dto';

export interface ListarAuditoriaObjetoInput {
  entidad: string;
  objetoId: string;
}

/** "Ver quién lo tocó" de una ficha: todo lo anotado sobre ese objeto, del más viejo al más nuevo. */
export class ListarAuditoriaObjetoUseCase {
  constructor(
    private readonly registros: RegistroAuditoriaRepository,
    private readonly locales: NombresDeLocalesPort,
  ) {}

  async execute(input: ListarAuditoriaObjetoInput): Promise<RegistroAuditoriaDTO[]> {
    // 'Venta' y 'venta' son la misma ficha (ver `normalizarEntidad`).
    const registros = await this.registros.listarPorObjeto(normalizarEntidad(input.entidad), input.objetoId);
    return aDtos(registros, this.locales);
  }
}
