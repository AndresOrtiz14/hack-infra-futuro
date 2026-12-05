import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { IsNull, Repository } from 'typeorm';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { TokenDeCorreo, type UsoDelToken } from '../../../domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '../../../domain/repositories/token-de-correo.repository';
import { TokenDeCorreoTypeOrmEntity } from './token-de-correo.orm-entity';

@Injectable()
export class TokenDeCorreoTypeOrmRepository implements TokenDeCorreoRepository {
  constructor(
    @InjectRepository(TokenDeCorreoTypeOrmEntity)
    private readonly repo: Repository<TokenDeCorreoTypeOrmEntity>,
  ) {}

  async guardar(token: TokenDeCorreo): Promise<void> {
    await this.repo.save(
      this.repo.create({
        id: token.id.toString(),
        tenantId: TenantContext.currentTenantId(),
        usuarioId: token.usuarioId,
        uso: token.uso,
        tokenHash: token.tokenHash,
        expiraEl: token.expiraEl,
        usadoEl: token.usadoEl,
        correo: token.correo,
      }),
    );
  }

  /**
   * LA ÚNICA CONSULTA DEL SISTEMA QUE NO FILTRA POR NEGOCIO, y es a propósito.
   *
   * El que hace click en el enlace de su correo todavía no inició sesión, así
   * que no hay negocio activo. Pedirle que primero diga a qué empresa pertenece
   * sería pedirle un dato para poder devolverle el acceso que perdió.
   *
   * Lo que hace que esto sea seguro es que el token son 32 bytes al azar: no se
   * adivina, y por eso alcanza él solo para identificar. Devuelve además a qué
   * negocio pertenece, para que quien llame abra el contexto correcto.
   */
  async buscarPorHash(
    tokenHash: string,
  ): Promise<{ token: TokenDeCorreo; tenantId: string } | null> {
    const fila = await this.repo.findOneBy({ tokenHash });
    if (fila === null) {
      return null;
    }
    return {
      tenantId: fila.tenantId,
      token: TokenDeCorreo.desdePersistencia(
        {
          usuarioId: fila.usuarioId,
          uso: fila.uso as UsoDelToken,
          tokenHash: fila.tokenHash,
          expiraEl: fila.expiraEl,
          usadoEl: fila.usadoEl,
          correo: fila.correo ?? null,
        },
        UniqueEntityId.desde(fila.id),
      ),
    };
  }

  /**
   * El consumo del enlace es UN solo UPDATE condicional: `usado_el` se estampa
   * únicamente si seguía en NULL y sin vencer, y `affected` dice si ESTA
   * llamada fue la que lo consumió. Dos peticiones simultáneas con el mismo
   * enlace se serializan en la fila: una afecta 1, la otra 0. Es la promesa
   * de "se usa UNA VEZ" de `CambiarClaveConTokenUseCase`, ahora cumplida en
   * la base (auditoría 24-08, P5).
   */
  async usarSiVigente(tokenHash: string, ahora: Date): Promise<boolean> {
    const resultado = await this.repo
      .createQueryBuilder()
      .update()
      .set({ usadoEl: ahora })
      .where('token_hash = :tokenHash', { tokenHash })
      .andWhere('usado_el IS NULL')
      .andWhere('expira_el > :ahora', { ahora })
      .execute();
    return resultado.affected === 1;
  }

  /**
   * Marca usados los que quedaran vivos.
   *
   * Se marcan en vez de borrarse: así queda el rastro de que se pidieron, que
   * es lo que permite ver después si alguien estuvo pidiendo enlaces de una
   * cuenta ajena en serie.
   */
  async invalidarLosDe(usuarioId: string, uso: string): Promise<void> {
    await this.repo.update(
      { usuarioId, uso, usadoEl: IsNull() },
      { usadoEl: new Date() },
    );
  }
}
