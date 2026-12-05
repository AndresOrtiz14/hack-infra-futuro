import type { ComoQuedoLaPasarela } from '../api/plataforma'
import type { TonoDeLaConsola } from './consola'

/**
 * PROBAR LA PASARELA, EN PALABRAS (O3, O4).
 *
 * El día que se pongan las llaves de Flow en producción, lo que hay que poder
 * leer de un vistazo es tres cosas: con qué se está cobrando, contra qué Flow,
 * y si las llaves firman. Traducirlo vive acá, separado de la pantalla, porque
 * confundir "las llaves están mal" con "Flow no contestó" haría cambiar llaves
 * que estaban bien.
 *
 * Nada de lo que llega acá lleva las llaves: el backend manda solo el modo, el
 * ambiente, si la firma fue aceptada y una explicación escrita por él.
 */

export interface PasarelaProbada {
  titulo: string
  tono: TonoDeLaConsola
  /** Las líneas chicas debajo del título, en orden. */
  detalles: string[]
}

const NOMBRE_DEL_AMBIENTE: Record<'sandbox' | 'produccion', string> = {
  sandbox: 'ambiente de pruebas (sandbox)',
  produccion: 'ambiente de producción',
}

export function comoSalioLaPrueba(resultado: ComoQuedoLaPasarela): PasarelaProbada {
  const detalles = [resultado.detalle]
  if (resultado.ambiente !== null) detalles.push(`Flow: ${NOMBRE_DEL_AMBIENTE[resultado.ambiente]}.`)

  if (resultado.pasarela === 'apagada') {
    return {
      titulo: 'La pasarela está apagada',
      tono: 'gray',
      detalles: [...detalles, 'Nadie puede pagar su plan con tarjeta. Para encenderla va PASARELA_MODO=flow.'],
    }
  }
  if (resultado.pasarela === 'simulada') {
    return {
      titulo: 'La pasarela es la simulada',
      tono: 'amber',
      detalles: [...detalles, 'Sirve para probar el camino completo, pero no cobra plata de verdad.'],
    }
  }
  if (resultado.llavesFirman === true) {
    // Verde es "puede cobrar". Las llaves buenas apuntando al sandbox no cobran
    // nada: el negocio queda pagado y la plata no llega nunca, así que va en
    // amarillo, igual que la simulada. Verde de un vistazo el día del encendido
    // sería la señal de que ya está, y es justo lo que hay que cachar.
    const enProduccion = resultado.ambiente === 'produccion'
    return {
      titulo: 'Las llaves de Flow están bien',
      tono: enProduccion ? 'green' : 'amber',
      detalles: [
        ...detalles,
        enProduccion
          ? 'Flow puede cobrar los planes.'
          : 'Ojo: está apuntando al sandbox, así que los cobros no son de verdad. En producción va FLOW_AMBIENTE=produccion.',
      ],
    }
  }
  if (resultado.llavesFirman === false) {
    return {
      titulo: 'Flow no aceptó las llaves',
      tono: 'red',
      detalles: [...detalles, 'Revisa FLOW_API_KEY y FLOW_SECRET_KEY en Railway. Nadie va a poder pagar así.'],
    }
  }
  return {
    titulo: 'No pudimos comprobar las llaves',
    tono: 'amber',
    detalles: [...detalles, 'Esto no dice que las llaves estén mal: Flow no contestó. Prueba de nuevo en un rato.'],
  }
}
