import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource, IsNull, Not } from 'typeorm';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { cifrar, cifrarTexto, descifrar, descifrarTexto } from '@shared/infrastructure/crypto/cofre';
import { BovedaDeFirmaPort, FirmaGuardada } from '../../../domain/ports/boveda-de-firma.port';
import { CertificadoDigitalOrmEntity } from './certificado-digital.orm-entity';

/**
 * La bóveda, contra la base.
 *
 * Guarda el archivo del certificado y su contraseña en la fila del certificado
 * al que pertenecen, cifrados. Así el secreto vive y muere con el certificado:
 * borrar uno borra el otro, y no queda un archivo huérfano dando vueltas.
 *
 * TODA consulta filtra por el negocio activo, igual que el resto de los
 * repositorios. Acá importa más que en ningún otro lado: un `where` sin tenant
 * dejaría que un negocio firmara con el certificado de otro, y eso ante el SII
 * es emitir a nombre de un tercero.
 */
@Injectable()
export class TypeOrmBovedaDeFirmaRepository extends BovedaDeFirmaPort {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {
    super();
  }

  async guardar(certificadoId: string, firma: FirmaGuardada): Promise<void> {
    const tenantId = TenantContext.currentTenantId();
    await this.dataSource.manager.update(
      CertificadoDigitalOrmEntity,
      { id: certificadoId, tenantId },
      {
        pfxCifrado: cifrar(firma.pfx),
        passwordCifrado: cifrarTexto(firma.password),
      },
    );
  }

  async abrir(certificadoId: string): Promise<FirmaGuardada | null> {
    const tenantId = TenantContext.currentTenantId();
    const fila = await this.dataSource.manager.findOne(CertificadoDigitalOrmEntity, {
      where: { id: certificadoId, tenantId },
    });
    // Los dos o ninguno: media firma no sirve para nada y devolverla a medias
    // haría fallar más adelante, con un error que no dice qué pasó.
    if (!fila?.pfxCifrado || !fila.passwordCifrado) {
      return null;
    }
    return {
      pfx: descifrar(fila.pfxCifrado),
      password: descifrarTexto(fila.passwordCifrado),
    };
  }

  async tieneFirma(certificadoId: string): Promise<boolean> {
    const tenantId = TenantContext.currentTenantId();
    // Cuenta sin traer los blobs ni descifrar nada. La misma exigencia que
    // `abrir`: las dos columnas o ninguna, porque media firma no sirve.
    const cuantas = await this.dataSource.manager.count(CertificadoDigitalOrmEntity, {
      where: {
        id: certificadoId,
        tenantId,
        pfxCifrado: Not(IsNull()),
        passwordCifrado: Not(IsNull()),
      },
    });
    return cuantas > 0;
  }
}
