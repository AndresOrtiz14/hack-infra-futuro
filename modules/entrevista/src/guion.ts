// La entrevista de respaldo: el guion que armó el analista para la panadería, pasado por las herramientas de verdad.
// Las frases de Carla son fijas (una por tipo de duda); las del agente salen del guion y de lo que devuelven las
// herramientas, así cada cifra que dice sale de una herramienta o del saludo que manda el servidor (la prueba lo
// revisa). Lo usan scripts/grabar-respaldo.ts (escribe respaldo/entrevista.json) y la prueba de simulación.
import type { Respuesta } from './herramientas.ts';
import type { EstadoDuda, TemaDuda } from './dudas.ts';
import { millones, numero } from './texto.ts';

export type Paso =
  | { tipo: 'agente' | 'carla'; texto: string }
  | { tipo: 'herramienta'; nombre: string; args: Record<string, unknown>; respuesta: Respuesta };

export type Llamar = (nombre: string, args: Record<string, unknown>) => Promise<Respuesta>;

interface DudaDelCruce {
  id: string;
  titulo: string;
  tema: TemaDuda;
  estado: EstadoDuda;
  pregunta?: string;
  siCalza?: string;
}

/** Lo que responde Carla a cada tipo de duda. `abrir`: la deja para después (marcar_duda abierta). */
const RESPUESTAS: { si: (x: DudaDelCruce) => boolean; carla: string; dice: string; abrir?: boolean; boletas?: boolean }[] = [
  { si: (x) => x.tema === 'ventas', carla: 'Del mesón: mucha gente paga en efectivo.', dice: 'mucha gente paga en efectivo en el mesón', boletas: true },
  { si: (x) => x.tema === 'socio_con_sancion', carla: 'No, solo puso capital. No participa en la administración.', dice: 'solo puso capital, no administra' },
  { si: (x) => x.tema === 'uso_de_la_plata', carla: 'Es un segundo horno industrial. La cotización la tengo en el correo, la subo después.', dice: 'la cotización la sube después', abrir: true },
  { si: (x) => x.tema === 'deuda_tesoreria', carla: 'Estoy armando un convenio con la Tesorería; lo subo cuando lo firme.', dice: 'está armando un convenio de pago con la Tesorería', abrir: true },
  {
    si: (x) => /^T10(\b|-)/.test(x.id),
    carla: 'Con el horno nuevo le voy a vender pan a dos casinos que ya me lo pidieron. Esas son ventas nuevas.',
    dice: 'con el horno nuevo le venderá pan a dos casinos que ya se lo pidieron',
  },
  { si: (x) => /^T5(\b|-)/.test(x.id), carla: 'Diciembre es Navidad, por el pan de pascua, y septiembre son las fiestas patrias.', dice: 'diciembre es Navidad por el pan de pascua y septiembre son las fiestas patrias' },
];
const OTRA = { carla: 'Eso te lo explico mejor después.', dice: 'lo explica después', abrir: true };

const d = (r: Respuesta) => (r.data ?? {}) as Record<string, any>;
const minuscula = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const PALABRA = ['ninguna', 'una', 'dos', 'tres', 'cuatro', 'cinco', 'seis'];

function comoQuedo(estado: EstadoDuda, siCalza: string | undefined, marcado: { titulo: string } | undefined): string {
  if (estado === 'validada') return `${siCalza ?? 'Listo.'} Lo revisé con tus fuentes y queda validada.`;
  if (estado === 'explicada') {
    return `${siCalza ?? 'Gracias.'} Queda explicada con lo que me dices.${marcado ? ` Si tienes un respaldo, te lo dejé marcado en tu cuenta: ${minuscula(marcado.titulo)}.` : ''}`;
  }
  return marcado ? `Queda abierta por ahora. Te dejé marcado en tu cuenta: ${minuscula(marcado.titulo)}. Cuando lo subas en la pantalla, se revisa al tiro.` : 'Queda abierta por ahora.';
}

/** `apertura`: el saludo que el servidor le pasa a ElevenLabs (lo escribe el analista). */
export async function correrGuion(llamar: Llamar, apertura: string): Promise<Paso[]> {
  const pasos: Paso[] = [];
  const agente = (texto: string) => pasos.push({ tipo: 'agente', texto });
  const carla = (texto: string) => pasos.push({ tipo: 'carla', texto });
  const usar = async (nombre: string, args: Record<string, unknown> = {}) => {
    const respuesta = await llamar(nombre, args);
    pasos.push({ tipo: 'herramienta', nombre, args, respuesta });
    if (!respuesta.ok) throw new Error(`${nombre} falló en el guion: ${respuesta.error}`);
    return respuesta;
  };

  agente(apertura);
  carla('Dale.');
  const cruce = d(await usar('cruzar_fuentes'));
  if (cruce.requiereEntrevista === false) {
    agente('Revisé tus datos y todo calza: no hay nada que aclarar ni que subir. Tu perfil queda listo para compartir. ¡Mucho éxito!');
    return pasos;
  }

  const dudas = (cruce.dudas ?? []) as DudaDelCruce[];
  const estados: EstadoDuda[] = [];
  for (const [i, x] of dudas.entries()) {
    const intro = i === 0 ? `Son ${numero(dudas.length)} cosas. Partamos por la más importante. ` : i === dudas.length - 1 ? 'La última. ' : 'Ahora otra. ';
    agente(`${intro}${x.pregunta ?? `${x.titulo}. ¿Cómo se explica?`}`);
    const r = RESPUESTAS.find((y) => y.si(x)) ?? OTRA;
    carla(r.carla);
    if ('boletas' in r && r.boletas) {
      agente('Tiene sentido. Para que el banco no tenga que creerte a ciegas, lo reviso con tus boletas del SII.');
      const b = d(await usar('fapro_ventas_y_boletas', { meses: 12 }));
      agente(`En el SII tus boletas y facturas suman ${millones(b.sii)} al mes.`);
    }
    const res = d(r.abrir ? await usar('marcar_duda', { duda: x.id, estado: 'abierta', explicacion: r.dice }) : await usar('validar_dato', { duda: x.id, lo_que_dice_la_pyme: r.dice }));
    estados.push(res.estado);
    agente(comoQuedo(res.estado, x.siCalza, res.pendiente));
  }

  agente('¿Quieres que veamos dónde tienes más chance?');
  carla('Sí, dale.');
  const fin = await usar('ver_financistas');
  const ops = (d(fin).opciones ?? []) as { corto: string; porQue: string[] }[];
  const cortos = ops.map((o) => o.corto);
  agente(
    `Según tus requisitos, calzas mejor con el ${cortos.length > 1 ? `${cortos.slice(0, -1).join(', el ')} y el ${cortos[cortos.length - 1]}` : cortos[0]}. ` +
      `${ops[0]?.porQue[0] ? `El primero ${ops[0].porQue[0]}.` : ''} Es una guía: cada institución decide.`,
  );
  carla('¿Pero me lo van a dar?');
  agente('No te lo puedo prometer: eso lo decide una persona en cada banco. Lo que sí, tu perfil llega con lo que aclaramos, y eso le ahorra trabajo al banco.');

  const cuenta = (e: EstadoDuda) => estados.filter((x) => x === e).length;
  const partes = (['validada', 'explicada', 'abierta'] as const)
    .filter((e) => cuenta(e) > 0)
    .map((e) => `${PALABRA[cuenta(e)] ?? numero(cuenta(e))} ${e}${cuenta(e) > 1 ? 's' : ''}`);
  const resumen = partes.length > 1 ? `${partes.slice(0, -1).join(', ')} y ${partes[partes.length - 1]}` : partes[0];
  agente(`Te quedaron ${resumen}. ${cruce.cierre ?? 'Lo que falta te lo dejé marcado en tu cuenta.'} ¡Mucho éxito!`);
  return pasos;
}
