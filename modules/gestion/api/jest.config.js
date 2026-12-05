/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  moduleNameMapper: {
    '^@shared/(.*)$': '<rootDir>/src/shared/$1',
    '^@modules/ventas/(.*)$': '<rootDir>/src/modules/core/ventas/$1',
    '^@modules/fiscal/(.*)$': '<rootDir>/src/modules/core/fiscal/$1',
    '^@modules/pagos/(.*)$': '<rootDir>/src/modules/core/pagos/$1',
    '^@modules/recetas/(.*)$': '<rootDir>/src/modules/core/recetas/$1',
    '^@modules/catalogo/(.*)$': '<rootDir>/src/modules/soporte/catalogo/$1',
    '^@modules/clientes/(.*)$': '<rootDir>/src/modules/soporte/clientes/$1',
    '^@modules/inventario/(.*)$': '<rootDir>/src/modules/soporte/inventario/$1',
    '^@modules/despacho/(.*)$': '<rootDir>/src/modules/soporte/despacho/$1',
    '^@modules/tesoreria/(.*)$': '<rootDir>/src/modules/soporte/tesoreria/$1',
    '^@modules/compras/(.*)$': '<rootDir>/src/modules/soporte/compras/$1',
    '^@modules/tenancy/(.*)$': '<rootDir>/src/modules/soporte/tenancy/$1',
    '^@modules/identidad/(.*)$': '<rootDir>/src/modules/soporte/identidad/$1',
    '^@modules/suscripciones/(.*)$': '<rootDir>/src/modules/soporte/suscripciones/$1',
    '^@modules/notificaciones/(.*)$': '<rootDir>/src/modules/generico/notificaciones/$1',
    '^@modules/codigos-barras/(.*)$': '<rootDir>/src/modules/generico/codigos-barras/$1',
  },
  // EL NIVEL RAPIDO: dominio y aplicacion, sin I/O. Es el que se corre cien
  // veces al dia, y por eso es el unico que `npm test` ejecuta.
  //
  // Los otros dos niveles terminan igual en `.spec.ts`, así que matchean este
  // patrón; quedan afuera por `testPathIgnorePatterns`, más abajo:
  //   *.int-spec.ts  un adapter contra Postgres real   -> npm run test:int
  //   *.e2e-spec.ts  recorrido HTTP completo           -> npm run test:e2e
  //
  // Ver docs/GUIA-BACKEND.md, seccion "Los tests".
  testMatch: ['**/?(*.)+(spec|test).[jt]s?(x)'],
  // test/ tiene su config aparte (test/jest-e2e.config.js, `npm run test:e2e`):
  // son tests de integración HTTP contra Postgres real, no unitarios. Sin este
  // ignore, *.e2e-spec.ts igual matchea el patrón de arriba (termina en
  // .spec.ts) y esta config unitaria intentaría correrlos también.
  // `.claude/worktrees/` son copias del repo que crean los agentes en worktrees
  // de git: sus specs son de OTRA rama y además chocan por tipos duplicados
  // (dos copias de `Money`, etc.), así que `npx jest` sin argumentos daba
  // suites en rojo que no son del repo.

  // QUE MIDE LA COBERTURA, que no es obvio y cambia el numero a la mitad.
  //
  // Sin `collectCoverageFrom`, jest mide SOLO los archivos que algun test
  // importa. Los que no importa nadie no aparecen: no cuentan como
  // descubiertos, cuentan como inexistentes. Medido asi el repo da 83.82% de
  // statements; declarando todo `src/` da 43.02%. El numerador es el mismo
  // (9.284) — lo que cambia es el denominador, y la diferencia son 10.505
  // sentencias en archivos que ningun test carga jamas.
  //
  // Va el numero honesto. Con el otro, agregar un modulo entero sin un solo
  // test NO mueve la aguja, porque los archivos nuevos tampoco entran al
  // denominador: seria un umbral ciego justo al peor caso.
  collectCoverageFrom: [
    'src/**/*.ts',
    '!src/**/*.spec.ts',
    '!src/**/*.int-spec.ts',
    // Puntos de entrada y wiring: son cableado de Nest, no reglas.
    '!src/main.ts',
    '!src/**/*.module.ts',
  ],

  // EL PISO DE HOY (45.78 / 34.66 / 49.00 / 46.63 con las exclusiones de
  // arriba), redondeado hacia abajo para que un cambio chico no rompa el build
  // por ruido. No es una meta: es un trinquete. Sube cuando alguien escribe
  // tests, y nunca baja.
  //
  // Subio de 44/33/47/45 al cubrir el arqueo y el cierre de caja (issue #14).
  // `tesoreria` sigue siendo el modulo mas grande del repo y el que menos se
  // prueba, y es la plata de la caja: queda mucho por cubrir ahi.
  coverageThreshold: {
    global: {
      statements: 45,
      branches: 34,
      functions: 48,
      lines: 46,
    },
  },

  testPathIgnorePatterns: [
    '/node_modules/',
    // `dist/` trae una COPIA compilada de cada spec: sin esto la suite corre
    // todo dos veces y, peor, la copia vieja puede pasar cuando el original ya
    // no compila. En el CI no existe, así que local y CI corrían distinto.
    '<rootDir>/dist/',
    '<rootDir>/test/',
    '/.claude/worktrees/',
    // Los tests de integracion viven junto al adapter que prueban, o sea
    // dentro de `src/`, y terminan en `.spec.ts` como todo lo demas. Sin este
    // ignore, `npm test` intentaria abrir Postgres y dejaria de ser el nivel
    // rapido.
    'int-spec',
  ],
};
