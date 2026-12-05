/** @type {import('ts-jest').JestConfigWithTsJest} */
// Config de Jest para los tests de integración (E2E HTTP) en test/**/*.e2e-spec.ts.
// Se deriva de la config unitaria (jest.config.js, en la raíz) en vez de
// copiar el moduleNameMapper a mano: así los alias de path (@shared, @modules/*)
// nunca se desincronizan entre las dos configs.
const configUnitaria = require('../jest.config.js');

module.exports = {
  ...configUnitaria,
  // rootDir se resuelve relativo a ESTE archivo (test/), así que '..' apunta
  // a la raíz del repo — ahí siguen resolviendo bien los '<rootDir>/src/...'
  // del moduleNameMapper heredado.
  rootDir: '..',
  testMatch: ['<rootDir>/test/**/*.e2e-spec.ts'],
  // La config unitaria hereda un testPathIgnorePatterns que excluye test/
  // entero (para que `npm test` no recoja los e2e) — acá hay que resetearlo,
  // si no ningún archivo bajo test/ pasaría el filtro.
  testPathIgnorePatterns: ['/node_modules/'],
  // Los setupFiles de acá corren ANTES de requerir cada archivo de test (y
  // por lo tanto antes de que ese archivo importe AppModule) — ver el
  // comentario en test/utils/variables-de-entorno.ts.
  setupFiles: ['<rootDir>/test/utils/variables-de-entorno.ts'],
  // Cada worker tiene su propia base (`gestio_test_<worker>`, ver
  // test/utils/variables-de-entorno.ts), así que las suites ya no se pisan
  // entre sí y pueden correr en paralelo. Antes acá había `maxWorkers: 1`
  // justamente porque compartían una sola base.
  //
  // 50% y no "todos los núcleos": cada worker levanta Nest entero y un pool de
  // conexiones contra el mismo Postgres, así que el cuello deja de ser la CPU
  // bastante antes de eso.
  maxWorkers: '50%',
  // Levantar Nest real + Postgres real es más lento que un test unitario
  // in-memory.
  //
  // 60s y no 30s: con las suites ya grandes (varias pasan de cien tests) y
  // corriendo una atrás de otra, los últimos tests compiten con el poller del
  // outbox —que reintenta emisiones al SII en cada tick— por la misma base. Con
  // 30s, un test cualquiera del final se pasaba por décimas y daba rojo un run
  // de cada tres, sin que hubiera nada roto. El rojo intermitente es peor que
  // un timeout holgado: enseña a ignorar la suite.
  testTimeout: 60000,
};
