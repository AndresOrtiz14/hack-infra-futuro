import { uuidCanonico } from './uuid-canonico';

/** Todas las formas que Postgres acepta para el mismo uuid terminan en una sola. */
describe('uuidCanonico', () => {
  const CANONICO = 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11';

  it.each([
    CANONICO,
    'A0EEBC99-9C0B-4EF8-BB6D-6BB9BD380A11',
    '{a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11}',
    'a0eebc999c0b4ef8bb6d6bb9bd380a11',
    'a0ee-bc99-9c0b-4ef8-bb6d-6bb9-bd38-0a11',
    '{a0eebc99-9c0b4ef8-bb6d6bb9-bd380a11}',
  ])('"%s" es el mismo negocio', (escrito) => {
    expect(uuidCanonico(escrito)).toBe(CANONICO);
  });

  it.each(['api', 'demo', '', 'a0eebc99-9c0b-4ef8-bb6d-6bb9bd380a1', 'g0eebc99-9c0b-4ef8-bb6d-6bb9bd380a11', null, 42])(
    '"%s" no es un uuid',
    (escrito) => {
      expect(uuidCanonico(escrito)).toBeNull();
    },
  );

  it('un valor enorme se descarta sin mirarlo', () => {
    expect(uuidCanonico('a'.repeat(1_000_000))).toBeNull();
  });
});
