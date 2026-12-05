import { AggregateRoot } from './aggregate-root';
import { DomainEvent } from './domain-event';
import { UniqueEntityId } from './unique-entity-id';

class CosaCreada implements DomainEvent {
  readonly eventName = 'cosa.creada';
  readonly occurredOn = new Date();
  constructor(readonly aggregateId: string) {}
}

interface CosaProps {
  nombre: string;
}

class Cosa extends AggregateRoot<CosaProps> {
  static crear(nombre: string): Cosa {
    const cosa = new Cosa({ nombre });
    cosa.record(new CosaCreada(cosa.id.toString()));
    return cosa;
  }

  static desdePersistencia(props: CosaProps, id: UniqueEntityId): Cosa {
    return new Cosa(props, id);
  }
}

describe('AggregateRoot y Entity (shared kernel)', () => {
  it('crear() registra el evento de creación', () => {
    const cosa = Cosa.crear('x');
    expect(cosa.domainEvents).toHaveLength(1);
    expect(cosa.domainEvents[0].eventName).toBe('cosa.creada');
    expect(cosa.domainEvents[0].aggregateId).toBe(cosa.id.toString());
  });

  it('pullDomainEvents drena la lista (publicar una sola vez)', () => {
    const cosa = Cosa.crear('x');
    expect(cosa.pullDomainEvents()).toHaveLength(1);
    expect(cosa.pullDomainEvents()).toHaveLength(0);
    expect(cosa.domainEvents).toHaveLength(0);
  });

  it('desdePersistencia rehidrata sin eventos y conserva el id', () => {
    const id = UniqueEntityId.desde('id-persistido');
    const cosa = Cosa.desdePersistencia({ nombre: 'x' }, id);
    expect(cosa.domainEvents).toHaveLength(0);
    expect(cosa.id.toString()).toBe('id-persistido');
  });

  it('la igualdad de entidades es por id, no por atributos', () => {
    const id = UniqueEntityId.desde('mismo-id');
    const a = Cosa.desdePersistencia({ nombre: 'a' }, id);
    const b = Cosa.desdePersistencia({ nombre: 'b' }, id);
    const c = Cosa.crear('a');
    expect(a.equals(b)).toBe(true);
    expect(a.equals(c)).toBe(false);
    expect(a.equals(null)).toBe(false);
  });
});
