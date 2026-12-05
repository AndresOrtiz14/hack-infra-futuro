import { RegistroDeIntentosEnMemoriaAdapter } from './registro-de-intentos-en-memoria.adapter';

/** La cuenta de intentos en memoria: ventana, bloqueos que se alargan, ráfagas, cambio de clave y limpieza. */
describe('Registro de intentos en memoria', () => {
  const MINUTO = 60_000;
  const REGLA = { maximo: 3, ventanaMs: 15 * MINUTO, bloqueosMs: [MINUTO, 5 * MINUTO, 15 * MINUTO] };
  const T0 = new Date('2026-10-03T12:00:00Z');
  const en = (ms: number) => new Date(T0.getTime() + ms);
  const intento = (registro: RegistroDeIntentosEnMemoriaAdapter, cuando: Date, validoDesde: Date | null = null) =>
    registro.anotarIntento([{ llave: 'k', regla: REGLA }], cuando, validoDesde);

  it('cuenta el intento y bloquea al llegar al máximo; el que llega al máximo igual pasa', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    expect(await intento(registro, en(0))).toBeNull();
    expect(await intento(registro, en(1_000))).toBeNull();
    expect(await intento(registro, en(2_000))).toBeNull();

    expect(await intento(registro, en(3_000))).toEqual(en(2_000 + MINUTO));
    expect(await intento(registro, en(2_000 + MINUTO))).toBeNull();
  });

  it('LOS BLOQUEOS SEGUIDOS SE ALARGAN: 1 minuto, después 5, después 15', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    let ahora = 0;
    const tresFallos = async () => {
      for (let i = 0; i < 3; i++) await intento(registro, en((ahora += 1_000)));
    };

    await tresFallos();
    expect(await intento(registro, en(ahora + 1))).toEqual(en(ahora + MINUTO));
    ahora += MINUTO;
    await tresFallos();
    expect(await intento(registro, en(ahora + 1))).toEqual(en(ahora + 5 * MINUTO));
    ahora += 5 * MINUTO;
    await tresFallos();
    expect(await intento(registro, en(ahora + 1))).toEqual(en(ahora + 15 * MINUTO));
  });

  it('si el último bloqueo terminó hace más de una ventana, vuelve a empezar por el corto', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    for (let i = 0; i < 3; i++) await intento(registro, en(i));
    const despues = 2 + MINUTO + 16 * MINUTO;
    for (let i = 0; i < 3; i++) await intento(registro, en(despues + i));

    expect(await intento(registro, en(despues + 10))).toEqual(en(despues + 2 + MINUTO));
  });

  it('UNA RÁFAGA EN PARALELO NO PASA ENTERA: cada intento queda contado antes de que llegue el siguiente', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();

    const resultados = await Promise.all(Array.from({ length: 10 }, () => intento(registro, en(0))));

    expect(resultados.filter((r) => r === null)).toHaveLength(3);
  });

  it('si alguna llave está bloqueada, no se anota nada en ninguna', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    for (let i = 0; i < 3; i++) await intento(registro, en(i));
    const otra = { llave: 'otra', regla: REGLA };

    await registro.anotarIntento([{ llave: 'k', regla: REGLA }, otra], en(10));
    await registro.anotarIntento([otra], en(11));
    await registro.anotarIntento([otra], en(12));

    // Si el intento bloqueado hubiera contado en "otra", esta ya estaría bloqueada.
    expect(await registro.anotarIntento([otra], en(13))).toBeNull();
  });

  it('LO ANOTADO ANTES DEL ÚLTIMO CAMBIO DE CLAVE NO CUENTA: la cuenta queda libre', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    for (let i = 0; i < 3; i++) await intento(registro, en(i));
    const cambio = en(30_000);

    expect(await intento(registro, en(31_000))).not.toBeNull();
    expect(await intento(registro, en(31_000), cambio)).toBeNull();
  });

  it('UNA LLAVE CON SU PROPIO validoDesde se cuenta con ese: la del lugar no la libera el cambio de clave de nadie', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    const delLugar = { llave: 'lugar', regla: REGLA, validoDesde: null };
    for (let i = 0; i < 3; i++) await registro.anotarIntento([delLugar], en(i));
    const cambio = en(30_000);

    // El cambio de clave de la llamada libera "k", pero no la del lugar.
    expect(await registro.anotarIntento([{ llave: 'k', regla: REGLA }, delLugar], en(31_000), cambio)).not.toBeNull();
  });

  it('una llave soloMirar frena si está bloqueada, pero no se le anota el intento', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    const mirada = { llave: 'lugar', regla: REGLA, soloMirar: true };
    for (let i = 0; i < 5; i++) {
      expect(await registro.anotarIntento([{ llave: `k${i}`, regla: REGLA }, mirada], en(i))).toBeNull();
    }
    expect(registro.tamano).toBe(5);

    for (let i = 0; i < 3; i++) await registro.anotarIntento([{ llave: 'lugar', regla: REGLA }], en(10 + i));
    expect(await registro.anotarIntento([{ llave: 'k9', regla: REGLA }, mirada], en(20))).not.toBeNull();
  });

  it('olvidar borra una llave, y olvidarLasQueEmpiezanCon todas las de una cuenta', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    for (const llave of ['entrada:rosa', 'entrada:rosa|lugar:1', 'entrada:rosa|lugar:2', 'entrada:rosalia|lugar:1']) {
      await registro.anotarIntento([{ llave, regla: REGLA }], en(0));
    }

    await registro.olvidar('entrada:rosa');
    await registro.olvidarLasQueEmpiezanCon('entrada:rosa|');

    expect(registro.tamano).toBe(1);
  });

  it('se barre sola: las llaves sin intentos vivos ni bloqueos recientes no se quedan para siempre', async () => {
    const registro = new RegistroDeIntentosEnMemoriaAdapter();
    for (let i = 0; i < 5_000; i++) {
      await registro.anotarIntento([{ llave: `inventado-${i}`, regla: REGLA }], en(0));
    }
    // Un bloqueo vigente no se barre aunque sea viejo de anotar.
    for (let i = 0; i < 3; i++) await registro.anotarIntento([{ llave: 'bloqueada', regla: { ...REGLA, bloqueosMs: [60 * MINUTO] } }], en(0));

    await registro.anotarIntento([{ llave: 'nueva', regla: REGLA }], en(16 * MINUTO));

    expect(registro.tamano).toBe(2);
  });
});
