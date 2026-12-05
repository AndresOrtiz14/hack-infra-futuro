import { ClaveInseguraException } from '../shared.exceptions';
import { exigirClaveSegura, problemaDeLaClave } from './politica-de-claves';

/**
 * Las claves que se adivinan en dos intentos no entran, y las razonables sí.
 *
 * El segundo grupo importa tanto como el primero: una política que rechaza
 * claves buenas empuja a la gente a anotarla en un papel pegado a la caja.
 */
describe('política de claves nuevas', () => {
  it.each([
    '12345678',
    '87654321',
    'aaaaaaaa',
    'abcdefgh',
    'password1',
    'P@ssw0rd!',
    'qwerty123',
    'admin123',
    'contraseña',
    'Contrasena1',
    'chile123',
    'Chile2026!',
    'colocolo',
    'Colo-Colo91',
    'hola1234',
    'teamo1234',
    'caja1234',
    'botilleria2026',
    'higestio1',
  ])('rechaza "%s" por ser de las más usadas', (clave) => {
    expect(problemaDeLaClave(clave)).toMatch(/de las más usadas/);
  });

  it('rechaza la clave que lleva el nombre de usuario, sin importar mayúsculas', () => {
    expect(problemaDeLaClave('Rosita-Rosales-88', { username: 'rosales' })).toMatch(/nombre de usuario/);
    expect(problemaDeLaClave('rosales', { username: 'ROSALES' })).not.toBeNull();
  });

  it('rechaza la clave que lleva la dirección del negocio', () => {
    expect(problemaDeLaClave('ElSolDeMaipu2026', { subdominio: 'elsol' })).toMatch(/dirección del negocio/);
    expect(problemaDeLaClave('aromos-del-sur', { subdominio: 'los-aromos' })).toBeNull();
    expect(problemaDeLaClave('mis-losaromos-9', { subdominio: 'los-aromos' })).toMatch(/dirección del negocio/);
  });

  it('una dirección cortita solo cuenta si es idéntica: "sol" no prohíbe "girasol"', () => {
    expect(problemaDeLaClave('girasol-del-norte', { subdominio: 'sol' })).toBeNull();
  });

  it('sigue pidiendo 8 caracteres', () => {
    expect(problemaDeLaClave('x7#Kq2!')).toMatch(/al menos 8/);
  });

  it.each(['unaClaveLarga1', 'clave-de-prueba', 'tres palabras sueltas', 'Pz7vK2qa', 'mate-con-sopaipillas'])(
    'acepta "%s"',
    (clave) => {
      expect(problemaDeLaClave(clave, { username: 'admin', subdominio: 'elsol' })).toBeNull();
    },
  );

  it('exigirClaveSegura corta con CLAVE_INSEGURA', () => {
    expect(() => exigirClaveSegura('12345678')).toThrow(ClaveInseguraException);
    expect(() => exigirClaveSegura('mate-con-sopaipillas')).not.toThrow();
  });

  it('UNA CLAVE LARGUÍSIMA SE RECHAZA AL TIRO, sin recorrerla: el alta es pública', () => {
    // Con la expresión de antes ("1111…1a" hacía retroceder a cada posición),
    // 40.000 caracteres dejaban al servidor cinco segundos sin contestar.
    const inicio = Date.now();
    expect(problemaDeLaClave('1'.repeat(40_000) + 'a')).toMatch(/hasta 128 caracteres/);
    expect(Date.now() - inicio).toBeLessThan(100);
  });

  it('la de 128 justos todavía se mira, y rápido', () => {
    const inicio = Date.now();
    expect(problemaDeLaClave('1'.repeat(127) + 'a')).toBeNull();
    expect(problemaDeLaClave('1'.repeat(129))).toMatch(/hasta 128 caracteres/);
    expect(Date.now() - inicio).toBeLessThan(50);
  });

  it.each(['🐶🍕🚲🌵🎸🧉🦙🍷', 'зелёный кот летит', 'πράσινη γάτα πετά', '緑の猫が空を飛ぶ'])(
    'acepta "%s": una clave en otra escritura o de puros emojis no es "de las más usadas"',
    (clave) => {
      expect(problemaDeLaClave(clave, { username: 'admin', subdominio: 'elsol' })).toBeNull();
    },
  );

  it('ocho veces el mismo emoji sí se rechaza: es una repetición', () => {
    expect(problemaDeLaClave('🙂🙂🙂🙂🙂🙂🙂🙂')).toMatch(/de las más usadas/);
  });

  it('con menos de cinco letras, la dirección solo cuenta si es idéntica: "mini" no prohíbe "dominio-rojo-77"', () => {
    expect(problemaDeLaClave('dominio-rojo-77', { subdominio: 'mini' })).toBeNull();
    expect(problemaDeLaClave('dominio-rojo-77', { username: 'rojo' })).toBeNull();
    expect(problemaDeLaClave('mi-elsol-2026-x', { subdominio: 'elsol' })).toMatch(/dirección del negocio/);
  });
});
