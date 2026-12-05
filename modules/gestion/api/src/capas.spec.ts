import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * LA REGLA DE CAPAS, VERIFICADA.
 *
 * `infrastructure → application → domain`, en una sola dirección. Sostener eso
 * a 76.000 líneas es raro, y es lo que hace testeable al resto del sistema sin
 * levantar infraestructura: un caso de uso que importa un parser concreto solo
 * se puede probar con ese parser.
 *
 * La disciplina se mantenía por costumbre y se verificaba a mano con `grep`.
 * Eso alcanza para saber cómo estamos hoy, no para que mañana siga igual: cada
 * import que se cuela hay que notarlo en una revisión, y ocho ya se habían
 * colado.
 *
 * Las excepciones de abajo están enumeradas una por una a propósito. Una lista
 * que se puede leer entera es una deuda; un patrón que las tape es una regla
 * que dejó de existir.
 */

const RAIZ = join(__dirname, 'modules');

/**
 * Lo que todavía cruza la línea, con el motivo por el que sigue.
 *
 * Los tres son de zona prohibida (`core/fiscal` y `core/ventas`): tocarlos
 * necesita autorización del dueño, así que quedaron anotados en vez de
 * arreglados. Ver el issue de capas.
 *
 * ESTA LISTA SOLO PUEDE ACHICARSE. Si agregás una entrada, estás moviendo la
 * regla en vez de cumplirla.
 */
const PENDIENTES: readonly string[] = [
  'core/fiscal/application/caf/cargar-caf-manual.use-case.ts',
  'core/fiscal/application/certificado/registrar-certificado-desde-archivo.use-case.ts',
  'core/ventas/application/comprobante/obtener-pdf-comprobante.use-case.ts',
];

function archivosDe(directorio: string, acumulado: string[] = []): string[] {
  for (const entrada of readdirSync(directorio)) {
    const camino = join(directorio, entrada);
    if (statSync(camino).isDirectory()) {
      archivosDe(camino, acumulado);
    } else if (camino.endsWith('.ts') && !camino.endsWith('.spec.ts')) {
      acumulado.push(camino);
    }
  }
  return acumulado;
}

/** El camino del módulo hacia adentro, con `/` en cualquier sistema. */
const comoRuta = (archivo: string) => relative(RAIZ, archivo).split(sep).join('/');

describe('las capas van en una sola dirección', () => {
  const deLaCapa = (capa: string) =>
    archivosDe(RAIZ).filter((archivo) => comoRuta(archivo).includes(`/${capa}/`));

  it('domain no importa NADA de framework', () => {
    // Es lo que hace que las reglas de negocio se puedan leer y probar sin
    // saber que existe Nest.
    const contaminados = deLaCapa('domain').filter((archivo) => {
      const contenido = readFileSync(archivo, 'utf8');
      return /from '@nestjs|from 'typeorm|from 'express/.test(contenido);
    });

    expect(contaminados.map(comoRuta)).toEqual([]);
  });

  it('domain no importa infrastructure', () => {
    const contaminados = deLaCapa('domain').filter((archivo) =>
      /from '[^']*infrastructure\//.test(readFileSync(archivo, 'utf8')),
    );

    expect(contaminados.map(comoRuta)).toEqual([]);
  });

  it('APPLICATION NO IMPORTA INFRASTRUCTURE, salvo lo que quedó anotado', () => {
    const contaminados = deLaCapa('application')
      .filter((archivo) => /from '[^']*infrastructure\//.test(readFileSync(archivo, 'utf8')))
      .map(comoRuta)
      .filter((ruta) => !PENDIENTES.includes(ruta));

    expect(contaminados).toEqual([]);
  });

  it('ningún módulo importa a otro desde domain ni application', () => {
    // El cruce entre bounded contexts va por `infrastructure/adapters/` o por
    // eventos. Si un caso de uso importa otro módulo, los dos pasan a
    // desplegarse y romperse juntos.
    const cruzados = [...deLaCapa('domain'), ...deLaCapa('application')].filter((archivo) =>
      /from '@modules\//.test(readFileSync(archivo, 'utf8')),
    );

    expect(cruzados.map(comoRuta)).toEqual([]);
  });

  it('la lista de pendientes no tiene entradas de más', () => {
    // Si alguien arregla uno y no saca la línea, la lista deja de decir la
    // verdad y el próximo cree que hay más deuda de la que hay.
    const siguenCruzando = deLaCapa('application')
      .filter((archivo) => /from '[^']*infrastructure\//.test(readFileSync(archivo, 'utf8')))
      .map(comoRuta);

    for (const pendiente of PENDIENTES) {
      expect(siguenCruzando).toContain(pendiente);
    }
  });
});

/**
 * LA PERSISTENCIA TYPEORM ES PLANA, VERIFICADO.
 *
 * `<agregado>.orm-entity.ts` y `typeorm-<agregado>.repository.ts`, uno al lado
 * del otro. Sin carpetas por tipo, sin `.typeorm-` en el nombre.
 *
 * Una convención vale por ser la única: mientras hubo una sola forma, cualquiera
 * sabía dónde estaba el repositorio de un agregado sin mirar. Con dos, hay que
 * mirar.
 *
 * Esto se había barrido a mano una vez y volvió a romperse cinco días después,
 * en un módulo que por lo demás la cumplía entera. Se rompió porque nada la
 * verificaba: la regla vivía en CLAUDE.md y dependía de que cada PR se acordara.
 * El precedente de que esto funciona es `migraciones.spec.ts`, que lleva un mes
 * impidiendo que vuelva a aparecer un timestamp duplicado.
 *
 * NO HAY LISTA DE EXCEPCIONES a propósito: hoy el repositorio cumple la regla
 * entera, así que la lista estaría vacía. Si alguna vez hace falta una, es que
 * se está moviendo la regla en vez de cumplirla.
 */
describe('la persistencia TypeORM es plana', () => {
  const carpetasTypeorm = () =>
    archivosDe(RAIZ)
      .map((archivo) => comoRuta(archivo))
      .filter((ruta) => ruta.includes('/infrastructure/persistence/typeorm/'));

  it('ningún archivo lleva `.typeorm-` en el nombre', () => {
    // El nombre correcto es `<agregado>.orm-entity.ts` o
    // `typeorm-<agregado>.repository.ts`, no `<agregado>.typeorm-entity.ts`.
    const conNombreViejo = carpetasTypeorm().filter((ruta) => ruta.includes('.typeorm-'));

    expect(conNombreViejo).toEqual([]);
  });

  it('no hay carpetas anidadas por tipo dentro de persistence/typeorm', () => {
    // Agrupar por tipo (`entities/`, `repositories/`) separa lo que se lee
    // junto: la entidad y su repositorio se tocan en el mismo cambio.
    const anidados = carpetasTypeorm().filter((ruta) => {
      const despuesDeTypeorm = ruta.split('/infrastructure/persistence/typeorm/')[1];
      return despuesDeTypeorm.includes('/');
    });

    expect(anidados).toEqual([]);
  });
});
