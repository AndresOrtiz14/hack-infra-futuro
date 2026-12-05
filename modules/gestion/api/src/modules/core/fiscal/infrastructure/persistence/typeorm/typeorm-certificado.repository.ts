import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, Not } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { encolarEnOutbox } from '@shared/infrastructure/outbox/outbox.store';
import { CertificadoDigital } from '../../../domain/entities/certificado-digital.entity';
import { CertificadoRepository } from '../../../domain/repositories/certificado.repository';
import { CertificadoCargadoAlMismoTiempoException } from '../../../fiscal.exceptions';
import { CertificadoDigitalOrmEntity } from './certificado-digital.orm-entity';
import { certificadoDigitalAOrm, certificadoDigitalDesdeOrm } from './fiscal-orm.mapper';

/** Adapter TypeORM de `CertificadoRepository` (Track F3). */
@Injectable()
export class TypeOrmCertificadoRepository implements CertificadoRepository {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  async guardar(certificado: CertificadoDigital): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.save(CertificadoDigitalOrmEntity, certificadoDigitalAOrm(certificado, tenantId));
      await encolarEnOutbox(manager, tenantId, certificado.id.toString(), certificado.domainEvents);
    });
  }

  async listar(): Promise<CertificadoDigital[]> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(CertificadoDigitalOrmEntity, { where: { tenantId } });
    return filas.map(certificadoDigitalDesdeOrm);
  }

  async guardarAlertaVencimiento(certificado: CertificadoDigital): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.update(
        CertificadoDigitalOrmEntity,
        { id: certificado.id.toString(), tenantId },
        { ultimoNivelNotificado: certificado.ultimoNivelNotificado },
      );
      await encolarEnOutbox(manager, tenantId, certificado.id.toString(), certificado.domainEvents);
    });
  }

  /**
   * ENTRE VARIOS CERTIFICADOS, EL QUE DE VERDAD SIRVE PARA FIRMAR.
   *
   * Antes recorría las filas en el orden que devolviera Postgres y se quedaba
   * con la primera vigente. Como el archivo cifrado vive en la misma fila y
   * subir el certificado creaba una fila nueva cada vez, podía quedarse con una
   * que tenía los datos del certificado pero no el archivo. El negocio veía su
   * certificado cargado y no podía emitir, y el error no explicaba nada.
   *
   * Por eso el orden es explícito y prefiere la fila COMPLETA: primero las que
   * tienen firma guardada, y entre esas la que vence más lejos. `descartarLosOtros`
   * evita que se acumulen, pero esto protege igual a los negocios que ya tenían
   * filas repetidas de antes.
   *
   * La vigencia la decide el dominio (`estaVigente`), no un `WHERE`: es la misma
   * regla que usa el resto del sistema y no puede tener dos versiones.
   */
  async vigente(hoy: Date): Promise<CertificadoDigital | null> {
    const tenantId = TenantContext.currentTenantId();
    const filas = await this.dataSource.manager.find(CertificadoDigitalOrmEntity, {
      where: { tenantId },
      order: { notValidAfter: 'DESC' },
    });
    const vigentes = filas.filter((fila) => certificadoDigitalDesdeOrm(fila).estaVigente(hoy));
    const conFirma = vigentes.find((fila) => fila.pfxCifrado && fila.passwordCifrado);
    const elegida = conFirma ?? vigentes[0];
    return elegida ? certificadoDigitalDesdeOrm(elegida) : null;
  }

  /**
   * DOS CARGAS A LA VEZ NO SE BORRAN ENTRE SÍ (01-12-2026). Antes cada una
   * guardaba su fila y después borraba "todas menos la mía": si las dos
   * llegaban a guardar antes de borrar, cada una borraba a la otra y el
   * negocio quedaba sin ningún certificado.
   *
   * Ahora borrar pasa de a una por negocio (un candado de la transacción), y
   * solo borra la que sigue existiendo: la que llega segunda encuentra su fila
   * ya borrada por la primera, no toca nada y lo dice. Siempre queda una, y es
   * una completa, porque cada carga llega acá después de guardar su archivo.
   */
  async descartarLosOtros(idQueSeQueda: string): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.transaction(async (manager) => {
      await manager.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${tenantId}:certificado-digital`]);
      const sigue = await manager.count(CertificadoDigitalOrmEntity, { where: { tenantId, id: idQueSeQueda } });
      if (sigue === 0) {
        throw new CertificadoCargadoAlMismoTiempoException();
      }
      await manager.delete(CertificadoDigitalOrmEntity, { tenantId, id: Not(idQueSeQueda) });
    });
  }
}
