# Los esquemas del SII, para validar sin mandar nada

Estos XSD permiten comprobar **antes de enviar** que un documento cumple el formato
del SII. Sirven para lo que el SII contesta mal: sus rechazos de esquema dicen
`"extra data at end of complex element"` sin nombrar el campo, y averiguarlo
cuesta una vuelta entera y folios quemados.

Con el validador local, el mismo error sale así:

```
element Acteco:  This element is not expected.
                 Expected is one of (GiroEmisor, CdgSIISucur, DirOrigen, CmnaOrigen, CiudadOrigen)
element TasaIVA: This element is not expected.
                 Expected is one of (MntExe, IVA, MntTotal)
```

**Cuatro de los siete errores de la certificación de boleta se habrían resuelto
en un minuto en vez de en una noche.**

## De dónde salió cada archivo

| Archivo | Origen |
|---|---|
| `DTE_v10.xsd` | `sii.cl/factura_electronica/factura_mercado/DTE_v10.xsd` |
| `EnvioDTE_v10.xsd` | idem |
| `SiiTypes_v10.xsd` | idem |
| `xmldsignature_v10.xsd` | `sii.cl/factura_electronica/xmldsignature_v10.xsd` |
| `EnvioBOLETA_v11.xsd` | **LibreDTE**, `LibreDTE/libredte-lib-core`, `resources/schemas/` |
| `LibroCV_v10.xsd` | **LibreDTE**, idem (libro de compras y ventas) |
| `LibroGuia_v10.xsd` | **LibreDTE**, idem (libro de guías de despacho) |
| `LceSiiTypes_v10.xsd`, `LceCal_v10.xsd`, `LceCoCertif_v10.xsd` | **LibreDTE**, idem. Los importan los dos libros |
| `RespuestaEnvioDTE_v10.xsd` | **LibreDTE**, idem (el acuse de recibo y la aceptación o reclamo) |
| `EnvioRecibos_v10.xsd`, `Recibos_v10.xsd` | **LibreDTE**, idem (el recibo de mercaderías) |

### Por qué el de boleta NO es el del SII

**El SII publica en su sitio una versión más vieja que su propio documento de
formato.** El de boleta que ellos publican no tiene `TpoDocRef` ni `FolioRef` en
la zona de referencia, pero el "Formato Boletas Electrónicas de Ventas y
Servicios" v4.2 dice que esos campos se agregaron, y el SII **acepta** en
producción documentos que los llevan: así se certificó el set de boleta el
11-09-2026.

LibreDTE mantiene la versión al día. Se usa la suya para el de boleta y la
oficial para el resto, donde no hay diferencia.

## El parche que hay que aplicar

`DescuentoPct` y `RecargoPct` declaran `minInclusive="0.00"` sobre `PctType`,
cuyo mínimo es `0.01`. Eso es una derivación inválida: un tipo restringido no
puede ampliar el rango del que hereda. Lo mismo pasa más abajo con seis campos
de cantidad y precio que declaran `minInclusive="0.0000"` sobre `Dec14_4Type`,
cuyo mínimo es `0.0001`.

El SII valida con Xerces, que lo deja pasar. `xmllint` y cualquier validador
estricto se niegan a compilar el esquema entero.

Por eso **esos `0.00` están cambiados a `0.01`, y esos `0.0000` a `0.0001`** en
las copias de acá. Solo afecta a un descuento, un recargo o una cantidad de
exactamente cero, que nadie emite: un descuento de 0% es no tener descuento.

El mismo mínimo deja afuera un caso que el SII sí acepta: en el libro de guías,
una guía de traslado interno no tiene impuesto y los libros reales escriben
`<TasaImp>0.00</TasaImp>`. Acá se omite el campo, que es opcional, en vez de
escribir un cero que el validador rechaza. Es la forma de no pelearse con el
esquema por algo que no significa nada.

## Cómo actualizarlos

Bajar de nuevo desde las URLs de la tabla, volver a aplicar el parche del `0.00`,
y correr `scripts/validar-xml-del-sii.ts` contra un documento que el SII haya
aceptado de verdad. Si ese documento deja de validar, el esquema nuevo está más
viejo que la realidad y hay que mirarlo antes de confiar.

## Y al revés: el esquema tampoco alcanza

En las respuestas del intercambio, el esquema declara `RutEmisor` y `RutReceptor`
como opcionales y el **formato oficial los marca obligatorios**
(`sii.cl/factura_electronica/formato_ic.pdf`). Un archivo sin ellos valida acá y
es incompleto allá.

Que valide no quiere decir que sirva. El esquema es el piso.

## Qué NO es esto

**No es el juez.** El esquema comprueba la forma, no el contenido: no sabe si los
montos cuadran, si el folio está autorizado ni si la firma es válida. Un
documento que valida acá puede volver rechazado igual.

Y puede dar falsos positivos cuando el esquema publicado se queda atrás, que es
justo lo que pasó con `TpoDocRef`. **Es una señal, no un veredicto:** si marca
algo que el SII ya aceptó, gana el SII.
