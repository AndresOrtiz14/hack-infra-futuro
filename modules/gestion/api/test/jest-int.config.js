/** @type {import('ts-jest').JestConfigWithTsJest} */
// EL NIVEL DEL MEDIO: un adapter contra Postgres real.
//
// Entre el test de dominio (instantáneo, sin dependencias) y el recorrido HTTP
// completo hay una franja que antes no tenía nombre: probar que un repositorio
// TypeORM, un lock de Postgres o una consulta SQL hacen lo que dicen. Eso
// necesita la base, pero NO necesita levantar la API ni firmar un token.
//
// Vivían mezclados con los e2e, así que costaban lo mismo que ellos y se
// corrían igual de poco.
//
// Se deriva de la config de e2e —no de la unitaria— porque comparte lo que
// importa: el arranque de la base por worker y los crons apagados.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- config de Jest, CommonJS
const configE2E = require('./jest-e2e.config.js');

module.exports = {
  ...configE2E,
  testMatch: ['<rootDir>/src/**/*.int-spec.ts', '<rootDir>/test/**/*.int-spec.ts'],
  // Un adapter contra Postgres no debería tardar como un recorrido HTTP; si
  // alguno se acerca a este número, probablemente sea un e2e disfrazado.
  testTimeout: 30000,
};
