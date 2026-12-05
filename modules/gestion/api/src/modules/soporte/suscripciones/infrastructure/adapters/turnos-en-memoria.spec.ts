import { FilaLlenaError, TurnosEnMemoria } from './turnos-en-memoria';

/** Un trabajo que queda abierto hasta que el test lo termina a mano. */
function trabajoAbierto<T = void>() {
  let terminar!: (valor: T) => void;
  let fallar!: (error: unknown) => void;
  const promesa = new Promise<T>((resolver, rechazar) => {
    terminar = resolver;
    fallar = rechazar;
  });
  return { promesa, terminar, fallar };
}

/** Deja correr todo lo que quedó pendiente en la cola de promesas. */
const dejarCorrer = () => new Promise<void>((resolver) => setImmediate(resolver));

describe('TurnosEnMemoria', () => {
  it('de a uno por llave, en orden de llegada', async () => {
    const turnos = new TurnosEnMemoria(5, 10);
    const orden: string[] = [];
    const primero = trabajoAbierto();

    const a = turnos.conTurno('negocio', async () => {
      orden.push('entra 1');
      await primero.promesa;
      orden.push('sale 1');
    });
    const b = turnos.conTurno('negocio', () => {
      orden.push('entra 2');
      return Promise.resolve();
    });
    const c = turnos.conTurno('negocio', () => {
      orden.push('entra 3');
      return Promise.resolve();
    });

    await dejarCorrer();
    expect(orden).toEqual(['entra 1']);

    primero.terminar();
    await Promise.all([a, b, c]);
    expect(orden).toEqual(['entra 1', 'sale 1', 'entra 2', 'entra 3']);
  });

  it('llaves distintas no se esperan entre sí', async () => {
    const turnos = new TurnosEnMemoria(5, 10);
    const lento = trabajoAbierto();
    const delLento = turnos.conTurno('negocio-lento', () => lento.promesa);

    await expect(turnos.conTurno('otro-negocio', () => Promise.resolve('listo'))).resolves.toBe('listo');

    lento.terminar();
    await delLento;
  });

  it('nunca corren más de los permitidos a la vez, aunque sean de llaves distintas', async () => {
    const turnos = new TurnosEnMemoria(3, 10);
    let corriendo = 0;
    let maximo = 0;
    const abiertos = Array.from({ length: 12 }, () => trabajoAbierto());

    const todos = abiertos.map((abierto, i) =>
      turnos.conTurno(`negocio-${i}`, async () => {
        corriendo += 1;
        maximo = Math.max(maximo, corriendo);
        await abierto.promesa;
        corriendo -= 1;
      }),
    );

    await dejarCorrer();
    expect(corriendo).toBe(3);

    // Se van terminando de a uno: cada cupo que se suelta lo toma el siguiente.
    for (const abierto of abiertos) {
      abierto.terminar();
      await dejarCorrer();
    }
    await Promise.all(todos);
    expect(maximo).toBe(3);
    expect(corriendo).toBe(0);
  });

  it('un negocio con muchos pedidos encolados ocupa un solo cupo: no deja a los demás detrás de su fila', async () => {
    const turnos = new TurnosEnMemoria(2, 10);
    const delInsistente = Array.from({ length: 6 }, () => trabajoAbierto());
    const insistente = delInsistente.map((abierto) => turnos.conTurno('insistente', () => abierto.promesa));

    // Con dos cupos y seis pedidos del mismo negocio esperando, otro negocio entra igual.
    await expect(turnos.conTurno('otro', () => Promise.resolve('entró'))).resolves.toBe('entró');

    delInsistente.forEach((abierto) => abierto.terminar());
    await Promise.all(insistente);
  });

  it('si el trabajo falla, el turno se suelta igual y el siguiente corre', async () => {
    const turnos = new TurnosEnMemoria(1, 10);
    const falla = turnos.conTurno('negocio', () => Promise.reject(new Error('se cayó la pasarela')));
    const sigue = turnos.conTurno('negocio', () => Promise.resolve('sigue'));

    await expect(falla).rejects.toThrow('se cayó la pasarela');
    await expect(sigue).resolves.toBe('sigue');
    // Y el cupo general quedó libre para cualquiera.
    await expect(turnos.conTurno('otro', () => Promise.resolve('libre'))).resolves.toBe('libre');
  });

  it('la fila de un negocio tiene tope: lo que no cabe se rechaza al tiro, sin correr', async () => {
    const turnos = new TurnosEnMemoria(1, 2);
    const abierto = trabajoAbierto();
    const corriendo = turnos.conTurno('negocio', () => abierto.promesa);
    const espera1 = turnos.conTurno('negocio', () => Promise.resolve());
    const espera2 = turnos.conTurno('negocio', () => Promise.resolve());

    const trabajo = jest.fn(() => Promise.resolve());
    await expect(turnos.conTurno('negocio', trabajo)).rejects.toBeInstanceOf(FilaLlenaError);
    expect(trabajo).not.toHaveBeenCalled();

    // El tope es por negocio: otro negocio se encola sin problema.
    const deOtro = turnos.conTurno('otro', () => Promise.resolve('cabe'));

    abierto.terminar();
    await Promise.all([corriendo, espera1, espera2]);
    await expect(deOtro).resolves.toBe('cabe');
    // Y cuando la fila se vacía, vuelve a aceptar.
    await expect(turnos.conTurno('negocio', () => Promise.resolve('de nuevo'))).resolves.toBe('de nuevo');
  });
});
