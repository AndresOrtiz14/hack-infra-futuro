import { TenantContext } from '@shared/infrastructure/tenant-context';
import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { Email } from '@shared/domain/value-objects/email.vo';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { TokenDeCorreo } from '../../domain/entities/token-de-correo.entity';
import { TokenDeCorreoRepository } from '../../domain/repositories/token-de-correo.repository';
import { InMemoryUsuarioRepository } from '../../infrastructure/persistence/in-memory/in-memory-usuario.repository';
import { ContextoDeNegocioPort } from '../ports/contexto-de-negocio.port';
import { EnlaceYaNoSirveException } from '../../identidad.exceptions';
import { ClaveInseguraException } from '@shared/shared.exceptions';
import { CambiarClaveConTokenUseCase, HasheadorDeClaves } from './cambiar-clave-con-token.use-case';

/**
 * EL ENLACE DE RECUPERACIÓN SE USA UNA VEZ, DE VERDAD (auditoría 24-08, P5).
 *
 * El escenario que hace daño: dos pestañas abiertas sobre el mismo enlace, dos
 * claves distintas, enviadas en la misma ventana. Con el `token.usar()` sobre
 * la copia leída, las dos pasaban y quedaba la del último en escribir — no
 * necesariamente la que el usuario cree haber puesto. La bóveda de mentira de
 * abajo imita a la base: cada lectura devuelve una COPIA de la fila (que es lo
 * que esconde la carrera), y el claim atómico es lo único que ve la fila viva.
 */
describe('Cambiar la clave con el enlace del correo', () => {
  const EL_SOL = 'tenant-el-sol';
  const AHORA = new Date('2026-08-25T12:00:00Z');

  const CONTEXTO: ContextoDeNegocioPort = {
    enElNegocio: (tenantId, trabajo) => TenantContext.run(tenantId, trabajo),
  };
  const HASH: HasheadorDeClaves = { hashear: async (plano) => `hash:${plano}` };

  function usuarioRosa(): Usuario {
    const u = Usuario.crear({
      username: NombreUsuario.crear('rosa'),
      passwordHash: PasswordHash.crear('hash:la-vieja'),
      esAdmin: true,
      email: Email.crear('rosa@gmail.com'),
    });
    return u;
  }

  /**
   * La bóveda COMO LA BASE: `buscarPorHash` rehidrata una copia por lectura
   * (dos peticiones ven ambas "sin usar") y `usarSiVigente` es el único que
   * toca la "fila" compartida, en un paso sincrónico — como el UPDATE
   * condicional del adapter real.
   */
  function bovedaComoLaBase(
    token: TokenDeCorreo,
    tenantId: string,
    apagados: Array<{ usuarioId: string; uso: string }> = [],
  ): TokenDeCorreoRepository {
    const fila = { usadoEl: token.usadoEl };
    return {
      guardar: async () => undefined,
      invalidarLosDe: async (usuarioId: string, uso: string) => {
        apagados.push({ usuarioId, uso });
      },
      buscarPorHash: async (hash: string) => {
        if (hash !== token.tokenHash) return null;
        return {
          tenantId,
          token: TokenDeCorreo.desdePersistencia(
            {
              usuarioId: token.usuarioId,
              uso: token.uso,
              tokenHash: token.tokenHash,
              expiraEl: token.expiraEl,
              usadoEl: fila.usadoEl,
              correo: token.correo,
            },
            UniqueEntityId.desde(token.id.toString()),
          ),
        };
      },
      usarSiVigente: async (hash: string, ahora: Date) => {
        if (hash !== token.tokenHash) return false;
        if (fila.usadoEl !== null || ahora.getTime() >= token.expiraEl.getTime()) return false;
        fila.usadoEl = ahora;
        return true;
      },
    };
  }

  /** `correo` es a dónde se mandó el enlace: `null` es un enlace de antes del 29-11-2026. */
  async function armar(correo: string | null = 'rosa@gmail.com') {
    const rosa = usuarioRosa();
    const usuarios = new InMemoryUsuarioRepository();
    await TenantContext.run(EL_SOL, () => usuarios.guardar(rosa));
    const { token, enClaro } = TokenDeCorreo.emitir({
      usuarioId: rosa.id.toString(),
      uso: 'recuperar_clave',
      ahora: AHORA,
      correo,
    });
    const apagados: Array<{ usuarioId: string; uso: string }> = [];
    const boveda = bovedaComoLaBase(token, EL_SOL, apagados);
    const caso = new CambiarClaveConTokenUseCase(usuarios, boveda, HASH, CONTEXTO);
    return { rosa, usuarios, enClaro, caso, apagados };
  }

  /**
   * #150 DE LA LISTA DEL 29-11. Pedir otro enlace ya no apaga los anteriores
   * (eso lo podía hacer cualquiera con el correo), así que se apagan al usar
   * uno. Y el enlace es del correo al que se mandó.
   */
  describe('los enlaces y el correo al que se mandaron (#150)', () => {
    it('al usar un enlace se apagan los otros que quedaran vivos', async () => {
      const { rosa, enClaro, caso, apagados } = await armar();

      await caso.execute({ token: enClaro, password: 'clave-nueva-1' }, AHORA);

      expect(apagados).toEqual([{ usuarioId: rosa.id.toString(), uso: 'recuperar_clave' }]);
    });

    it('SI LE CAMBIARON EL CORREO DESPUÉS, el enlace de la casilla vieja no abre nada', async () => {
      const { rosa, usuarios, enClaro, caso } = await armar();
      const leida = (await TenantContext.run(EL_SOL, () => usuarios.buscarPorId(rosa.id)))!;
      leida.corregir({ email: Email.crear('otra@gmail.com') });
      await TenantContext.run(EL_SOL, () => usuarios.guardar(leida));

      await expect(caso.execute({ token: enClaro, password: 'clave-nueva-1' }, AHORA)).rejects.toThrow(
        EnlaceYaNoSirveException,
      );
      const final = await TenantContext.run(EL_SOL, () => usuarios.buscarPorId(rosa.id));
      expect(final?.passwordHash.valor).toBe('hash:la-vieja');
    });

    it('un enlace de antes (sin correo guardado) cambia la clave, pero no confirma ningún correo', async () => {
      const { rosa, usuarios, enClaro, caso } = await armar(null);

      await caso.execute({ token: enClaro, password: 'clave-nueva-1' }, AHORA);

      const final = await TenantContext.run(EL_SOL, () => usuarios.buscarPorId(rosa.id));
      expect(final?.passwordHash.valor).toBe('hash:clave-nueva-1');
      expect(final?.emailVerificadoEl).toBeNull();
    });
  });

  it('cambia la clave, confirma el correo y quema el enlace', async () => {
    const { rosa, usuarios, enClaro, caso } = await armar();

    await caso.execute({ token: enClaro, password: 'clave-nueva-1' }, AHORA);

    const final = await TenantContext.run(EL_SOL, () => usuarios.buscarPorId(rosa.id));
    expect(final?.passwordHash.valor).toBe('hash:clave-nueva-1');
    expect(final?.emailVerificadoEl).toEqual(AHORA);
    // El mismo enlace, de nuevo: ya no sirve.
    await expect(caso.execute({ token: enClaro, password: 'otra-clave-9' }, AHORA)).rejects.toThrow(
      EnlaceYaNoSirveException,
    );
  });

  it('dos peticiones CONCURRENTES con el mismo enlace: una gana, la otra recibe "ya se usó", y la clave que queda es la del ganador', async () => {
    const { rosa, usuarios, enClaro, caso } = await armar();

    // Las dos leen el token sin usar antes de que ninguna lo marque: la
    // carrera real de las dos pestañas. Con el código viejo pasaban las dos y
    // este test fallaba.
    const resultados = await Promise.allSettled([
      caso.execute({ token: enClaro, password: 'clave-pestana-1' }, AHORA),
      caso.execute({ token: enClaro, password: 'clave-pestana-2' }, AHORA),
    ]);

    const exitos = resultados.filter((r) => r.status === 'fulfilled');
    const fracasos = resultados.filter((r) => r.status === 'rejected');
    expect(exitos).toHaveLength(1);
    expect(fracasos).toHaveLength(1);
    expect((fracasos[0]).reason).toBeInstanceOf(EnlaceYaNoSirveException);

    // La clave guardada es EXACTAMENTE la del que ganó: el perdedor murió en
    // el claim, antes de tocar al usuario.
    const ganadora = resultados[0].status === 'fulfilled' ? 'clave-pestana-1' : 'clave-pestana-2';
    const final = await TenantContext.run(EL_SOL, () => usuarios.buscarPorId(rosa.id));
    expect(final?.passwordHash.valor).toBe(`hash:${ganadora}`);
  });

  it('un enlace vencido no cambia nada', async () => {
    const { enClaro, caso } = await armar();
    const enDosDias = new Date(AHORA.getTime() + 48 * 60 * 60 * 1000);
    await expect(caso.execute({ token: enClaro, password: 'clave-tardia-1' }, enDosDias)).rejects.toThrow(
      EnlaceYaNoSirveException,
    );
  });

  it('CORTA LAS SESIONES ABIERTAS con la clave vieja: deja anotado cuándo se cambió', async () => {
    const { rosa, usuarios, enClaro, caso } = await armar();

    await caso.execute({ token: enClaro, password: 'clave-nueva-1' }, AHORA);

    const final = await TenantContext.run(EL_SOL, () => usuarios.buscarPorId(rosa.id));
    expect(final?.credencialesCambiadasEl).toEqual(AHORA);
  });

  it('UNA CLAVE DE LAS QUE SE ADIVINAN NO ENTRA, y el enlace sigue sirviendo para elegir otra', async () => {
    const { rosa, usuarios, enClaro, caso } = await armar();

    await expect(caso.execute({ token: enClaro, password: 'chile2026' }, AHORA)).rejects.toThrow(ClaveInseguraException);
    // Tampoco las de siempre con tilde y número al final.
    await expect(caso.execute({ token: enClaro, password: 'Contraseña1' }, AHORA)).rejects.toThrow(
      ClaveInseguraException,
    );

    await caso.execute({ token: enClaro, password: 'mate-con-sopaipillas' }, AHORA);
    const final = await TenantContext.run(EL_SOL, () => usuarios.buscarPorId(rosa.id));
    expect(final?.passwordHash.valor).toBe('hash:mate-con-sopaipillas');
  });
});
