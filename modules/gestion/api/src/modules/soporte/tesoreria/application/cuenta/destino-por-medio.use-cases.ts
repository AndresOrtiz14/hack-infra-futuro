import { UniqueEntityId } from '@shared/domain/unique-entity-id';
import { CuentaRepository } from '../../domain/repositories/cuenta.repository';
import { DestinoPorMedioRepository } from '../../domain/repositories/destino-por-medio.repository';
import { MedioPago } from '../../domain/value-objects/medio-pago.vo';
import { DestinoPorMedioInvalidoException, CuentaNoEncontradaException } from '../../tesoreria.exceptions';

export interface DestinoPorMedioDTO {
  medio: string;
  cuentaId: string;
  cuentaNombre: string;
  cuentaTipo: string;
}

/** El mapa medio → cuenta del local activo, con el nombre y tipo de cada cuenta. */
export class ConsultarDestinoPorMedioUseCase {
  constructor(
    private readonly destinos: DestinoPorMedioRepository,
    private readonly cuentas: CuentaRepository,
  ) {}

  async execute(): Promise<DestinoPorMedioDTO[]> {
    const mapa = await this.destinos.listar();
    const salida: DestinoPorMedioDTO[] = [];
    for (const d of mapa) {
      const cuenta = await this.cuentas.buscarPorId(d.cuentaId);
      if (cuenta === null) {
        // La cuenta se borró: mostrar el medio sin cuenta es más honesto que
        // esconderlo, así el dueño ve que hay algo que reconfigurar.
        continue;
      }
      salida.push({
        medio: d.medio,
        cuentaId: cuenta.id.toString(),
        cuentaNombre: cuenta.nombre,
        cuentaTipo: cuenta.tipo.codigo,
      });
    }
    return salida;
  }
}

export interface GuardarDestinoPorMedioInput {
  destinos: Array<{ medio: string; cuentaId: string }>;
}

/**
 * Reemplaza el mapa completo del local activo.
 *
 * RN1 de C1: la cuenta asignada a `efectivo` tiene que ser de tipo `caja`. Es la
 * única que se arquea con billetaje y la única con topes de efectivo; poner el
 * efectivo en una cuenta de banco haría que el arqueo cuente plata que no está
 * en el cajón.
 */
export class GuardarDestinoPorMedioUseCase {
  constructor(
    private readonly destinos: DestinoPorMedioRepository,
    private readonly cuentas: CuentaRepository,
  ) {}

  async execute(input: GuardarDestinoPorMedioInput): Promise<void> {
    const vistos = new Set<string>();
    const validados = [];
    for (const d of input.destinos) {
      const medio = MedioPago.desdeCodigo(d.medio).codigo;
      if (vistos.has(medio)) {
        throw new DestinoPorMedioInvalidoException(`El medio ${medio} viene dos veces`);
      }
      vistos.add(medio);
      const cuenta = await this.cuentas.buscarPorId(UniqueEntityId.desde(d.cuentaId));
      if (cuenta === null) {
        throw new CuentaNoEncontradaException(d.cuentaId);
      }
      if (!cuenta.activa) {
        throw new DestinoPorMedioInvalidoException(
          `La cuenta ${cuenta.nombre} está desactivada: elige una activa para ${medio}`,
        );
      }
      if (medio === 'efectivo' && !cuenta.tipo.esCaja()) {
        throw new DestinoPorMedioInvalidoException(
          `El efectivo tiene que ir a una cuenta de tipo caja (${cuenta.nombre} es ${cuenta.tipo.codigo}): es la única que se cuenta en el cajón`,
        );
      }
      validados.push({ medio, cuentaId: cuenta.id });
    }
    await this.destinos.guardar(validados);
  }
}
