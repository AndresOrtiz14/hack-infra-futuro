import { Rut } from '@shared/domain/value-objects/rut.vo';
import { EventPublisher } from '@shared/application/event-publisher';
import { Cliente } from '../domain/entities/cliente.entity';
import { ClienteRepository } from '../domain/repositories/cliente.repository';
import { RutClienteDuplicadoException } from '../clientes.exceptions';
import { ContactoClienteInput, contactoClienteDesde } from './cliente-contacto.input';

export interface RegistrarClienteInput {
  nombre: string;
  rut?: string | null;
  contacto?: ContactoClienteInput | null;
  notas?: string;
  razonSocial?: string;
  giro?: string | null;
  direccion?: string | null;
  comuna?: string | null;
  ciudad?: string | null;
}

export interface RegistrarClienteOutput {
  id: string;
}

export class RegistrarClienteUseCase {
  constructor(
    private readonly clientes: ClienteRepository,
    private readonly publisher: EventPublisher,
  ) {}

  async execute(input: RegistrarClienteInput): Promise<RegistrarClienteOutput> {
    const rut = input.rut ? Rut.crear(input.rut) : null;
    if (rut != null && (await this.clientes.existeRut(rut))) {
      throw new RutClienteDuplicadoException(rut.valor);
    }
    const cliente = Cliente.crear({
      nombre: input.nombre,
      rut,
      datosContacto: contactoClienteDesde(input.contacto),
      notas: input.notas,
      razonSocial: input.razonSocial,
      giro: input.giro,
      direccion: input.direccion,
      comuna: input.comuna,
      ciudad: input.ciudad,
    });
    await this.clientes.guardar(cliente);
    await this.publisher.publish(cliente.pullDomainEvents());
    return { id: cliente.id.toString() };
  }
}
