import { InMemoryEventPublisher } from '@shared/infrastructure/in-memory-event-publisher';
import { TenantContext } from '@shared/infrastructure/tenant-context';
import { AplicarLoQueDiceLaPasarela } from '../../application/aplicar-lo-que-dice-la-pasarela';
import { CambiarAdicionalesUseCase } from '../../application/cambiar-adicionales.use-case';
import { CambiarTarjetaUseCase } from '../../application/cambiar-tarjeta.use-case';
import { CobrarAdicionalesDeAnualesUseCase } from '../../application/cobrar-adicionales-de-anuales.use-case';
import { CancelarSuscripcionUseCase } from '../../application/cancelar-suscripcion.use-case';
import { CompletarInscripcion } from '../../application/completar-inscripcion';
import { PonerAdicionalesAlContratar } from '../../application/poner-adicionales-al-contratar';
import { CompletarInscripcionesEnCursoUseCase } from '../../application/completar-inscripciones-en-curso.use-case';
import { ConfirmarPagoNotificadoUseCase } from '../../application/confirmar-pago-notificado.use-case';
import { ConsultarSuscripcionDelNegocioUseCase } from '../../application/consultar-suscripcion-del-negocio.use-case';
import { IniciarPagoConTarjetaUseCase } from '../../application/iniciar-pago-con-tarjeta.use-case';
import { PasarelaDeCobroPort } from '../../application/ports/pasarela-de-cobro.port';
import { SincronizarSuscripcionesUseCase } from '../../application/sincronizar-suscripciones.use-case';
import { VolverDeLaInscripcionUseCase } from '../../application/volver-de-la-inscripcion.use-case';
import { Suscripcion } from '../../domain/entities/suscripcion.entity';
import { EnlacesDeCobro } from '../configuracion/configuracion-de-pasarela';
import { InMemoryCobroDeAdicionalesRepository } from '../persistence/in-memory/in-memory-cobro-de-adicionales.repository';
import { InMemorySuscripcionRepository } from '../persistence/in-memory/in-memory-suscripcion.repository';
import { PasarelaSimuladaAdapter } from '../simulada/pasarela-simulada.adapter';
import {
  AdicionalesDelNegocioEnMemoria,
  CandadoEnMemoria,
  DatosDelNegocioEnMemoria,
  PruebaDelNegocioEnMemoria,
  RegistroDePagosEnMemoria,
  TarifasFijas,
} from './dobles-del-cobro';

/** Las direcciones de desarrollo: el front local está en la lista, como con `CORS_ORIGINS`. */
export const ENLACES_DE_PRUEBA = new EnlacesDeCobro({ CORS_ORIGINS: 'http://localhost:5174' });

export const NEGOCIO = '00000000-0000-4000-8000-00000000c0b1';
export const OTRO_NEGOCIO = '00000000-0000-4000-8000-00000000c0b2';

/**
 * EL COBRO ARMADO ENTERO EN MEMORIA, para los tests de los casos de uso.
 *
 * La pasarela es la simulada de verdad (la misma de desarrollo), y todo lo
 * demás son dobles con las reglas que importan. `pasarela` se puede cambiar por
 * otra para probar la apagada o una que falla.
 */
export class EscenarioDelCobro {
  readonly suscripciones = new InMemorySuscripcionRepository();
  readonly registro = new RegistroDePagosEnMemoria();
  readonly candado = new CandadoEnMemoria();
  /** La prueba de cada negocio: el mes gratis del anual la estira hasta el primer cobro. */
  readonly prueba = new PruebaDelNegocioEnMemoria();
  readonly negocios = new DatosDelNegocioEnMemoria(this.registro, this.prueba)
    .con(NEGOCIO, { nombre: 'Los Aromos', subdominio: 'losaromos', correo: 'rosa@losaromos.cl' })
    .con(OTRO_NEGOCIO, { nombre: 'El Sol', subdominio: 'elsol', correo: 'sol@elsol.cl' });
  readonly tarifas = new TarifasFijas();
  readonly adicionales = new AdicionalesDelNegocioEnMemoria();
  readonly cobrosDeAdicionales = new InMemoryCobroDeAdicionalesRepository();
  /** Los eventos que salieron: acá se ve el aviso de tarjeta rechazada. */
  readonly eventos = new InMemoryEventPublisher();
  readonly simulada: PasarelaSimuladaAdapter;
  readonly pasarela: PasarelaDeCobroPort;

  /** Sin pasarela, la simulada. Si la que llega es simulada, es la misma de los botones. */
  constructor(pasarela?: PasarelaDeCobroPort) {
    this.simulada =
      pasarela instanceof PasarelaSimuladaAdapter ? pasarela : new PasarelaSimuladaAdapter(ENLACES_DE_PRUEBA);
    this.pasarela = pasarela ?? this.simulada;
  }

  get aplicador(): AplicarLoQueDiceLaPasarela {
    return new AplicarLoQueDiceLaPasarela(this.suscripciones, this.registro, this.eventos, this.tarifas);
  }

  get iniciar(): IniciarPagoConTarjetaUseCase {
    return new IniciarPagoConTarjetaUseCase(this.suscripciones, this.pasarela, this.negocios, this.candado);
  }

  get completarInscripcion(): CompletarInscripcion {
    return new CompletarInscripcion(
      this.suscripciones,
      this.pasarela,
      this.negocios,
      this.tarifas,
      this.aplicador,
      this.prueba,
      new PonerAdicionalesAlContratar(
        this.cobrosDeAdicionales,
        this.pasarela,
        this.adicionales,
        this.tarifas,
        this.registro,
      ),
    );
  }

  get cambiarAdicionales(): CambiarAdicionalesUseCase {
    return new CambiarAdicionalesUseCase(
      this.suscripciones,
      this.cobrosDeAdicionales,
      this.pasarela,
      this.adicionales,
      this.tarifas,
      this.candado,
      this.registro,
    );
  }

  get cobrarAdicionalesDeAnuales(): CobrarAdicionalesDeAnualesUseCase {
    return new CobrarAdicionalesDeAnualesUseCase(
      this.suscripciones,
      this.cobrosDeAdicionales,
      this.pasarela,
      this.adicionales,
      this.tarifas,
      this.candado,
      this.eventos,
      this.registro,
    );
  }

  get volver(): VolverDeLaInscripcionUseCase {
    return new VolverDeLaInscripcionUseCase(this.suscripciones, this.negocios, this.candado, this.completarInscripcion);
  }

  get completarInscripcionesEnCurso(): CompletarInscripcionesEnCursoUseCase {
    return new CompletarInscripcionesEnCursoUseCase(
      this.suscripciones,
      this.pasarela,
      this.candado,
      this.completarInscripcion,
    );
  }

  get confirmar(): ConfirmarPagoNotificadoUseCase {
    return new ConfirmarPagoNotificadoUseCase(this.suscripciones, this.pasarela, this.candado, this.aplicador);
  }

  get cancelar(): CancelarSuscripcionUseCase {
    return new CancelarSuscripcionUseCase(this.suscripciones, this.pasarela, this.candado, this.aplicador);
  }

  get cambiarTarjeta(): CambiarTarjetaUseCase {
    return new CambiarTarjetaUseCase(this.suscripciones, this.pasarela, this.negocios, this.candado);
  }

  get sincronizar(): SincronizarSuscripcionesUseCase {
    return new SincronizarSuscripcionesUseCase(this.suscripciones, this.pasarela, this.candado, this.aplicador);
  }

  get consultar(): ConsultarSuscripcionDelNegocioUseCase {
    return new ConsultarSuscripcionDelNegocioUseCase(this.suscripciones, this.pasarela);
  }

  /** El token de la página simulada que devolvió "pagar con tarjeta". */
  static tokenDe(url: string): string {
    return new URL(url).searchParams.get('token') ?? '';
  }

  /**
   * El recorrido de O3-CA1 hasta la vuelta: pagar, apretar un botón de la
   * página simulada y volver. Devuelve lo que la vuelta contestó.
   */
  async pagarConTarjeta(
    decision: 'aprobar' | 'rechazar' = 'aprobar',
    negocioId: string = NEGOCIO,
    plan = 'inicio',
    periodicidad: 'mensual' | 'anual' = 'mensual',
  ): Promise<{ resultado: 'ok' | 'error'; token: string }> {
    const { url } = await this.iniciar.execute({ negocioId, plan, periodicidad });
    const token = EscenarioDelCobro.tokenDe(url);
    const inscripcion = this.simulada.resolverInscripcion(token, decision);
    if (inscripcion === null) {
      throw new Error('La página simulada no reconoció el token');
    }
    const { resultado } = await this.volver.execute({ suscripcionId: inscripcion.suscripcionId, token });
    return { resultado, token };
  }

  /** La suscripción de un negocio, leída como la leería el caso de uso. */
  suscripcionDe(negocioId: string = NEGOCIO): Promise<Suscripcion | null> {
    return TenantContext.run(negocioId, () => this.suscripciones.buscarDelNegocioActual());
  }
}
