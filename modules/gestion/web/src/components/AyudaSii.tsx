import { useState, type ReactNode } from 'react'
import { foliosQueNecesita, type FolioQueNecesita, type Necesidad } from '../lib/folios'
import { tokens } from '../api/client'
import { empresaDelSubdominio } from '../api/config'
import { useAuth } from '../lib/auth'
import { enlaceDeSoporte } from '../lib/soporte'

/**
 * DE DÓNDE SE SACAN EL CERTIFICADO Y LOS FOLIOS.
 *
 * Las dos pantallas de la puesta en marcha piden dos archivos que el
 * comerciante no tiene y, la primera vez, ni siquiera sabe que existen. Decirle
 * "sube tu certificado" y "sube el CAF que descargas del SII" es correcto y no
 * sirve de nada: son dos trámites afuera del sistema, cada uno con su nombre
 * propio, sus requisitos y su menú escondido en el sitio del SII.
 *
 * Lo que sigue es el trámite entero, en el orden en que hay que hacerlo, con el
 * enlace directo a la página exacta. No a la portada del SII: a la página donde
 * se aprieta el botón. La diferencia entre las dos cosas son seis menús.
 *
 * ESTO NO ES UN MANUAL APARTE, y es a propósito. Un PDF de ayuda se escribe una
 * vez, queda viejo y nadie lo abre. Acá está al lado del campo que hay que
 * llenar, cerrado por defecto para no estorbarle a quien ya sabe.
 */

/** La lista oficial del SII de quiénes pueden vender certificados. */
const PROVEEDORES_SII = 'https://www.sii.cl/servicios_online/1039-certificado_digital-1182.html'

/**
 * La página del SII donde se piden los folios, directo.
 *
 * Es la que está detrás de Servicios online, Factura electrónica, Sistema de
 * facturación de mercado, Timbraje electrónico, Solicitar timbraje. Con el
 * enlace directo son cero menús.
 */
const SOLICITAR_FOLIOS_SII = 'https://palena.sii.cl/cvc_cgi/dte/of_solicita_folios'

/**
 * Los que más usa un comercio chico, de la lista acreditada del SII.
 *
 * Son una ayuda para partir, no una recomendación: cualquiera de la lista
 * oficial sirve igual y el enlace a la lista completa está siempre arriba.
 */
const CERTIFICADORAS = [
  { nombre: 'E-CertChile', detalle: 'de la Cámara de Comercio de Santiago' },
  { nombre: 'Firma.cl', detalle: 'antes E-Sign' },
  { nombre: 'Acepta', detalle: '' },
]

export function ComoConseguirCertificado() {
  return (
    <Desplegable titulo="No tengo certificado digital, ¿de dónde lo saco?">
      <p>
        Lo vende una autoridad certificadora acreditada por el SII, no el SII. Se compra por
        internet y queda listo el mismo día. Dura entre uno y tres años según el plazo que
        contrates, y cuando vence se renueva.
      </p>
      <Paso numero={1} titulo="Elige una certificadora">
        Cualquiera de la lista oficial sirve. Las más usadas por un comercio chico son{' '}
        {CERTIFICADORAS.map((c, i) => (
          <span key={c.nombre}>
            {i > 0 && (i === CERTIFICADORAS.length - 1 ? ' y ' : ', ')}
            <span className="font-medium text-tinta">{c.nombre}</span>
            {c.detalle && ` ${c.detalle}`}
          </span>
        ))}
        .
        <Enlace href={PROVEEDORES_SII}>Ver la lista oficial del SII</Enlace>
      </Paso>
      <Paso numero={2} titulo="Pide el de factura electrónica">
        Va a nombre de una persona: el dueño, o el representante legal si es una empresa. Nunca a
        nombre de la empresa, porque el certificado identifica a quien firma.
      </Paso>
      {/* LA TRAMPA. El SII ofrece "centralizar" el certificado en su nube, que
          es cómodo para entrar al sitio del SII y deja al comerciante SIN el
          archivo. Sin archivo no se puede firmar desde acá, y se entera recién
          al volver a esta pantalla. */}
      <Paso numero={3} titulo="Pide que te lo entreguen como archivo">
        Tiene que ser un archivo <span className="font-mono text-tinta">.pfx</span> o{' '}
        <span className="font-mono text-tinta">.p12</span>, con su clave. Si eliges dejarlo
        centralizado en la nube del SII, o instalado solo en el navegador, no vas a tener el archivo
        y no vas a poder emitir desde acá.
      </Paso>
      <Paso numero={4} titulo="Vuelve acá y súbelo">
        Con el archivo y su clave. Nosotros leemos el RUT, el número de serie y la vigencia: no
        tienes que copiar nada a mano.
      </Paso>
    </Desplegable>
  )
}

/**
 * @param tipoElegido código del documento que el comerciante seleccionó, para
 *   decirle exactamente qué elegir en el formulario del SII. Es el dato que más
 *   se equivoca: en el SII los documentos se eligen por número, no por nombre.
 * @param nombreDelTipo cómo se llama ese documento en cristiano.
 * @param rut el del negocio, para pegarlo en el formulario sin ir a buscarlo.
 */
export function ComoConseguirFolios({
  tipoElegido,
  nombreDelTipo,
  rut,
}: {
  tipoElegido: number
  nombreDelTipo: string
  rut?: string | null
}) {
  return (
    <Desplegable titulo="No tengo folios, ¿cómo los pido?">
      <p>
        Los folios los da el SII, gratis, y se piden por internet. Necesitas tener tu certificado
        digital y estar autorizado como emisor electrónico. Si todavía no lo estás,{' '}
        <EnlaceDeSoporteSii asunto="Autorización de emisor electrónico">escríbenos</EnlaceDeSoporteSii> y te
        acompañamos en ese trámite.
      </p>
      <Paso numero={1} titulo="Entra a pedir timbraje">
        <Enlace href={SOLICITAR_FOLIOS_SII}>Solicitar folios en el SII</Enlace>
        <span className="mt-1 block">
          Te va a pedir tu certificado digital para identificarte.
        </span>
      </Paso>
      <Paso numero={2} titulo="Elige el documento por su número">
        {/* En el formulario del SII los documentos van por código. El nombre
            que ve acá y el número que ve allá no se parecen, y ahí es donde se
            piden folios del tipo equivocado. */}
        Para {nombreDelTipo.toLowerCase()} es el código{' '}
        <span className="font-mono font-semibold text-tinta">{tipoElegido}</span>. Es el mismo
        documento que elegiste acá abajo.
      </Paso>
      {/* LO QUE MÁS SORPRENDE: no es un trámite, es uno por documento. Quien no
          lo sabe pide los de boleta, ve que funciona, y se entera de que no
          puede emitir factura con el cliente esperando en el mostrador. */}
      <Paso numero={3} titulo="Repite por cada documento que emitas">
        Los folios son por documento: los de boleta no sirven para factura ni para nota de crédito.
        En la misma pantalla del SII puedes pedir todos de una pasada, uno por uno, y bajas un
        archivo por cada uno. Acá arriba tienes la lista de los que te faltan.
      </Paso>
      <Paso numero={4} titulo="Pide para dos o tres meses">
        Pide una cantidad que te dure: los folios no se vencen mientras no los uses, y quedarte sin
        ellos un sábado en la tarde significa no poder emitir. Nosotros te avisamos cuando te vayan
        quedando pocos.
      </Paso>
      <Paso numero={5} titulo="Descarga el archivo y súbelo acá">
        El SII te va a dar un archivo <span className="font-mono text-tinta">.xml</span>, que es el
        archivo de folios. Súbelo acá abajo tal cual: reconocemos solos para qué documento es.
      </Paso>
      {rut && (
        <p className="text-grisclaro">
          El RUT que te va a pedir es el de tu negocio:{' '}
          <span className="font-mono font-medium text-tinta">{rut}</span>
        </p>
      )}
    </Desplegable>
  )
}

/**
 * Cerrado por defecto: quien ya hizo el trámite no necesita volver a leerlo, y
 * quien no lo hizo lo tiene a un click, en el mismo lugar donde se atascó.
 *
 * TIENE QUE VERSE COMO ALGO QUE SE ABRE. Era una línea de letra chica con un
 * "+" gris al final, y en la auditoría de comodidad (16-10-2026) nadie la leyó
 * como un botón: parecía un subtítulo más. Ahora es una caja con borde, la
 * flecha que se da vuelta y 44 px de alto, el tamaño que se toca con el dedo.
 */
export function Desplegable({
  titulo,
  children,
  className = 'mb-4',
}: {
  titulo: string
  children: ReactNode
  className?: string
}) {
  const [abierto, setAbierto] = useState(false)
  return (
    <div className={`rounded-lg border border-linea bg-white ${className}`}>
      <button
        type="button"
        onClick={() => setAbierto((a) => !a)}
        aria-expanded={abierto}
        className="flex min-h-11 w-full items-center justify-between gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-tinta transition-colors hover:bg-bgsoft"
      >
        {titulo}
        <Flecha abierta={abierto} />
      </button>
      {abierto && (
        <div className="space-y-3 border-t border-linea px-3 py-3 text-xs leading-relaxed text-gris">
          {children}
        </div>
      )}
    </div>
  )
}

/** La flecha de lo que se despliega: apunta abajo cerrado y arriba abierto. */
export function Flecha({ abierta }: { abierta: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={2}
      className={`size-4 shrink-0 text-gris transition-transform ${abierta ? 'rotate-180' : ''}`}
    >
      <path d="M6 9l6 6 6-6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function Paso({ numero, titulo, children }: { numero: number; titulo: string; children: ReactNode }) {
  return (
    <div className="flex gap-3">
      {/* El número importa: es un trámite con orden, y saltarse un paso hace
          que el siguiente no se pueda hacer. */}
      <span className="mt-0.5 grid size-5 shrink-0 place-items-center rounded-full bg-bgsoft font-mono text-xs font-semibold text-gris">
        {numero}
      </span>
      <div>
        <span className="font-medium text-tinta">{titulo}. </span>
        {children}
      </div>
    </div>
  )
}

/**
 * "ESCRÍBENOS", CON A DÓNDE.
 *
 * La puesta en marcha decía "escríbenos" sin decir dónde, y no había ningún
 * canal a la vista. Ahora es el correo de soporte, armado con el negocio, su
 * dirección y la pantalla, para poder ayudar sin preguntar de vuelta.
 *
 * `asunto` va sin el negocio: se le agrega acá, así en la bandeja se ve de
 * quién es antes de abrirlo.
 */
export function EnlaceDeSoporteSii({ asunto, children }: { asunto?: string; children: ReactNode }) {
  const { config } = useAuth()
  const negocio = tokens.tenant || config?.nombreFantasia || config?.razonSocial || undefined
  const subdominio = empresaDelSubdominio() ?? undefined
  const quien = [negocio, subdominio ? `(${subdominio})` : undefined].filter(Boolean).join(' ')
  const href = enlaceDeSoporte({
    negocio,
    subdominio,
    pantalla: 'Configuración, pestaña SII',
    asunto: asunto === undefined ? undefined : quien ? `${asunto} · ${quien}` : asunto,
  })
  return (
    <a href={href} className="font-medium text-acento hover:underline">
      {children}
    </a>
  )
}

/** Los enlaces al SII abren aparte: nadie quiere perder lo que está llenando. */
function Enlace({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noreferrer"
      className="mt-1 inline-flex items-center gap-1 font-medium text-acento hover:underline"
    >
      {children}
      <span aria-hidden>↗</span>
    </a>
  )
}


/**
 * QUÉ DOCUMENTOS LE FALTAN, uno por uno.
 *
 * La tabla de arriba muestra lo que YA tiene. Esto muestra lo que va a
 * necesitar, que es distinto y es lo que no se sabe: un documento del que
 * nunca pidió folios no aparece en ninguna parte, así que el negocio no tiene
 * cómo enterarse de que le falta hasta el día que lo necesita.
 *
 * El orden no es alfabético ni por código: es por cuánta falta le hace.
 */
export function FoliosQueTeFaltan({
  disponiblesPorTipo,
  usaRemitos,
  alElegir,
}: {
  disponiblesPorTipo: Map<number, number>
  usaRemitos?: boolean
  /** Deja el formulario de abajo apuntando a ese documento, sin buscarlo en el menú. */
  alElegir: (codigo: number) => void
}) {
  const necesita = foliosQueNecesita({ usaRemitos })
  const pendientes = necesita.filter((f) => (disponiblesPorTipo.get(f.codigo) ?? 0) === 0)

  if (pendientes.length === 0) {
    return (
      <p className="mb-4 rounded-lg bg-okbg px-3 py-2 text-xs text-ok">
        Tienes folios de todos los documentos que usa tu negocio.
      </p>
    )
  }

  return (
    <div className="mb-4 rounded-lg border border-linea">
      <div className="border-b border-linea px-3 py-2.5 text-xs font-medium">
        Los folios se piden por documento
      </div>
      <ul className="divide-y divide-linea">
        {pendientes.map((f) => (
          <li key={f.codigo} className="flex items-start gap-3 px-3 py-2.5">
            <span className="mt-0.5 shrink-0 rounded bg-bgsoft px-1.5 py-0.5 font-mono text-xs font-semibold text-gris">
              {f.codigo}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-baseline gap-x-2">
                <span className="text-xs font-medium">{f.nombre}</span>
                <Falta necesidad={f.necesidad} />
              </div>
              <p className="mt-0.5 text-xs leading-relaxed text-gris">{f.porQue}</p>
            </div>
            {/* Deja el formulario listo para ESE documento: el que acaba de
                bajar el archivo de factura no tiene por qué buscarlo en un
                menú de siete opciones. */}
            <button
              type="button"
              onClick={() => alElegir(f.codigo)}
              className="shrink-0 text-xs font-medium text-acento hover:underline"
            >
              Cargar
            </button>
          </li>
        ))}
      </ul>
      <div className="border-t border-linea px-3 py-2.5 text-xs">
        <Enlace href={SOLICITAR_FOLIOS_SII}>Pedirlos en el SII</Enlace>
      </div>
    </div>
  )
}

/** Cuánta falta hace, dicho en cristiano y no con un color a secas. */
function Falta({ necesidad }: { necesidad: Necesidad }) {
  const texto: Record<Necesidad, string> = {
    siempre: 'Te hace falta',
    probable: 'Te lo van a pedir',
    quizas: 'Solo si te aplica',
  }
  const tono: Record<Necesidad, string> = {
    siempre: 'text-alerta',
    probable: 'text-gris',
    quizas: 'text-grisclaro',
  }
  return <span className={`text-xs ${tono[necesidad]}`}>{texto[necesidad]}</span>
}

export type { FolioQueNecesita }
