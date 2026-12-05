import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { randomBytes } from 'node:crypto';
import { TenantCreado } from '../../../tenancy/domain/events/tenant-creado.event';
import { UsuarioRepository } from '../../domain/repositories/usuario.repository';
import { Usuario } from '../../domain/entities/usuario.entity';
import { NombreUsuario } from '../../domain/value-objects/nombre-usuario.vo';
import { PasswordHash } from '../../domain/value-objects/password-hash.vo';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { DomainEventBus } from '@shared/infrastructure/nest/domain-event-bus';
import { BcryptHashService } from '../nest/bcrypt-hash.service';

/** La clave cuando el entorno no trae `ADMIN_INICIAL_PASSWORD`, o sea solo fuera de
 *  producción (ahí la variable es obligatoria). La misma del negocio de demo, y tiene que
 *  pasar la regla de claves nuevas (RN-33): era `ChangeMe123!`, que el alta rechaza. */
export const ADMIN_INICIAL_PASSWORD_DE_DESARROLLO = 'tetera-cometa-pino';

/** Password del admin que se siembra FUERA de producción (la demo y las pruebas).
 *  Configurable por entorno (`ADMIN_INICIAL_PASSWORD`). En producción no se usa: ver
 *  `claveDelAdminSembrado`. */
export const ADMIN_INICIAL_PASSWORD_DEFECTO =
  process.env.ADMIN_INICIAL_PASSWORD ?? ADMIN_INICIAL_PASSWORD_DE_DESARROLLO;

/**
 * CON QUÉ CLAVE NACE EL ADMIN QUE SIEMBRA ESTE MANEJADOR (29-11-2026, #151).
 *
 * En producción el alta crea al primer usuario con la clave que eligió quien se
 * registra, y recién después publica `tenant.creado`; cuando el evento llega,
 * el negocio ya tiene administrador y acá no se hace nada. Este manejador solo
 * siembra en producción cuando el alta se cayó a la mitad (un despliegue, un
 * reinicio) entre guardar el negocio y crear su usuario.
 *
 * Antes ese admin nacía con `ADMIN_INICIAL_PASSWORD`, que es la misma para
 * todos los negocios: quedaba un negocio vivo con una clave que conoce
 * cualquiera que conozca la del servidor. Ahora nace con una clave AL AZAR
 * que no se guarda ni se muestra en ninguna parte: nadie puede entrar con ella,
 * y para usar esa cuenta hay que ponerle una clave nueva desde soporte. Es la
 * forma de "obligarlo a cambiarla" sin agregar una marca nueva a la base.
 *
 * Fuera de producción sigue la de siempre, para que la demo y las pruebas que
 * dan de alta sin clave puedan entrar.
 */
export function claveDelAdminSembrado(entorno: { NODE_ENV?: string } = process.env): string {
  if (entorno.NODE_ENV === 'production') return randomBytes(24).toString('base64url');
  return ADMIN_INICIAL_PASSWORD_DEFECTO;
}

@Injectable()
export class OnTenantCreadoHandler implements OnModuleInit {
  private readonly logger = new Logger(OnTenantCreadoHandler.name);

  constructor(
    private readonly usuarioRepository: UsuarioRepository,
    private readonly bus: DomainEventBus,
    private readonly hash: BcryptHashService,
  ) {}

  onModuleInit(): void {
    this.bus.subscribe('tenant.creado', (evento) =>
      this.handle(evento as TenantCreado)
    );
  }

  async handle(event: TenantCreado): Promise<void> {
    // Seteamos el contexto del tenant para que el repositorio guarde con el tenantId correcto
    return TenantContext.run(event.aggregateId, async () => {
      // LA PREGUNTA ES "¿ESTE NEGOCIO YA TIENE ADMINISTRADOR?", NO "¿EXISTE UN
      // USUARIO LLAMADO admin?" (revisión adversaria del 25-08).
      //
      // La escena: el dueño renombra su usuario `admin` a `danilo`, que es lo
      // que `CorregirUsuarioUseCase` permite y libera el nombre. Meses después
      // alguien aprieta el botón de reparar sobre ese negocio SANO y se
      // re-emite `tenant.creado`. Preguntando por el nombre, acá no había
      // ningún `admin`, así que se creaba uno NUEVO, activo, con
      // `ADMIN_INICIAL_PASSWORD` — y si esa variable viene del entorno, es LA
      // MISMA clave para todos los negocios de la plataforma. Quedaba una
      // cuenta de administrador que el dueño no pidió, con una clave que
      // conoce cualquiera que conozca el default. El mismo agujero se abría en
      // el alta normal cuando el registro elegía un nombre de usuario distinto
      // de `admin`.
      //
      // Se cuentan también los DESACTIVADOS: un negocio que apagó a todos sus
      // administradores está encerrado afuera, y de ahí se sale con un rescate
      // deliberado, no fabricándole una cuenta con la clave por defecto a
      // espaldas del dueño.
      const usuarios = await this.usuarioRepository.listar();
      if (usuarios.some((u) => u.esAdmin)) {
        return; // El negocio ya tiene quién lo administre: la siembra no corresponde.
      }

      // Y el chequeo del nombre se queda igual, ahora como lo que siempre fue:
      // el guard de la unicidad del username (RN-02). Sin él, un negocio con un
      // usuario `admin` que NO es administrador haría reventar el INSERT contra
      // el único, y el buzón reintentaría eso hasta rendirse.
      const username = NombreUsuario.crear('admin');
      if (await this.usuarioRepository.buscarPorUsername(username)) {
        return;
      }

      // En producción, con una clave al azar que nadie conoce; fuera de
      // producción, con la de desarrollo (ver `claveDelAdminSembrado`).
      const enProduccion = process.env.NODE_ENV === 'production';
      const admin = Usuario.crear({
        username,
        nombre: `Administrador de ${event.nombre}`,
        passwordHash: PasswordHash.crear(await this.hash.hashear(claveDelAdminSembrado())),
        esAdmin: true,
        // El primer administrador del negocio es su dueño.
        esDueno: true,
      });

      await this.usuarioRepository.guardar(admin);
      if (enProduccion) {
        // Que se vea: es un negocio que nació a medias y alguien lo estaba
        // registrando. Sin clave conocida, hay que reponérsela desde soporte.
        this.logger.warn(
          `El negocio ${event.nombre} (${event.aggregateId}) no tenía administrador: el alta se cortó a la mitad. ` +
            'Se le creó el usuario admin con una clave al azar que nadie conoce; para entrar hay que ponerle una nueva desde soporte.',
        );
      }
    });
  }
}
