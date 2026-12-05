// @ts-check
const tseslint = require('typescript-eslint');
const prettier = require('eslint-config-prettier');

/**
 * ARRANCA CON EL PISO DONDE ESTÁ HOY, NO CON EL TECHO.
 *
 * Este repo llegó a 1.294 archivos sin linter. Encender todo en `error` de una
 * dejaría el paso de CI en rojo desde el primer día con 112 hallazgos, y un
 * check que nace rojo no se arregla: se aprende a ignorar.
 *
 * Entonces casi todo entra como `warn`, con `--max-warnings` clavado en el
 * número de hoy (ver el script `lint`). El número puede bajar y nunca subir:
 * cada PR que limpia algo baja el tope, y el que ensucia no pasa.
 *
 * UNA SOLA REGLA BLOQUEA: `no-floating-promises`. Con ocho crons y handlers
 * asíncronos por todos lados, una promesa sin await se traga el error en
 * silencio, y este sistema emite documentos ante el Estado. Hoy hay CERO
 * violaciones en `src/`, así que ponerla en `error` no cuesta nada y cierra la
 * puerta para siempre.
 *
 * Las reglas con tipos necesitan `projectService`, que es lo que hace que esto
 * tarde ~75 s en vez de ~10 s. Vale la pena: `no-floating-promises` y todo el
 * grupo `no-unsafe-*` no existen sin información de tipos.
 */
module.exports = tseslint.config(
  {
    ignores: ['dist/**', 'coverage/**', 'node_modules/**', '.claude/**'],
  },

  ...tseslint.configs.recommendedTypeChecked,

  {
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: __dirname,
      },
    },
    // Un `eslint-disable` que ya no suprime nada es basura que confunde: dice
    // que hay un problema donde no lo hay. Que avise.
    linterOptions: {
      reportUnusedDisableDirectives: 'warn',
    },
    rules: {
      // --- La única que bloquea ---
      '@typescript-eslint/no-floating-promises': 'error',

      // --- El resto avisa. Los números son los de hoy, para que se vea el
      //     tamaño de cada deuda sin tener que correr nada ---
      '@typescript-eslint/no-unsafe-member-access': 'warn', // 1502
      '@typescript-eslint/no-unsafe-assignment': 'warn', //     448
      '@typescript-eslint/no-explicit-any': 'warn', //          250
      '@typescript-eslint/no-unsafe-argument': 'warn', //       238
      '@typescript-eslint/require-await': 'warn', //            218
      '@typescript-eslint/no-unsafe-call': 'warn', //           177
      '@typescript-eslint/no-unsafe-return': 'warn', //          85
      '@typescript-eslint/unbound-method': 'warn', //            82
      '@typescript-eslint/no-unnecessary-type-assertion': 'warn', // 41
      '@typescript-eslint/no-base-to-string': 'warn', //          7
      '@typescript-eslint/no-redundant-type-constituents': 'warn', // 4
      '@typescript-eslint/restrict-template-expressions': 'warn', //  5
      '@typescript-eslint/no-require-imports': 'warn', //         2
      '@typescript-eslint/no-unsafe-enum-comparison': 'warn', //  1

      // 53 hoy, y es exactamente como se acumularon los doce símbolos muertos
      // que encontró la auditoría (issue #18). Sube a `error` cuando ese issue
      // cierre; ponerla ahora sería mezclar dos trabajos en un PR.
      '@typescript-eslint/no-unused-vars': [
        'warn',
        // `_` adelante para lo que se ignora a propósito: parámetros que la
        // firma exige pero el cuerpo no usa.
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_', caughtErrorsIgnorePattern: '^_' },
      ],
    },
  },

  // Los archivos de configuración en JS plano no están en el programa de
  // TypeScript (jest.config.js, test/jest-e2e.config.js, los .mjs de scripts),
  // así que las reglas con tipos no pueden analizarlos y tiraban error de
  // parseo. Se lintean sin tipos.
  {
    files: ['**/*.js', '**/*.mjs', '**/*.cjs'],
    extends: [tseslint.configs.disableTypeChecked],
  },

  // Prettier al final: apaga las reglas de formato para que las dos
  // herramientas no se peleen por las comas.
  prettier,
);
