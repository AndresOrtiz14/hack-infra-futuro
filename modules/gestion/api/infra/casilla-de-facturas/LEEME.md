# La casilla de facturas

Cada negocio recibe las facturas de sus proveedores en
`<su subdominio>@facturas.higestio.com`. El negocio registra esa dirección en el
SII como su correo de intercambio, y desde ahí cada proveedor la manda sola.

```
proveedor ──correo──> Cloudflare Email Routing (facturas.higestio.com, catch-all)
                         └─> Worker casilla-de-facturas (worker.js)
                               └─> POST /api/correo-entrante/facturas  (higestio-api)
                                     └─> bandeja del negocio (compras_bandeja_facturas)
```

Costo: $0. Email Routing y los Workers del plan gratis alcanzan de sobra
(100.000 pedidos al día).

## Encenderla, una sola vez

1. **Railway, `higestio-api`:** `CASILLA_LLAVE` con 48 caracteres al azar
   (`openssl rand -hex 24`). Sin esta variable la API no recibe ningún correo.
2. **Cloudflare, `higestio.com` → Email → Email Routing → Settings → Subdomains:**
   agregar `facturas`. Cloudflare crea solo los MX y el TXT de
   `facturas.higestio.com`. No toca el correo de `higestio.com`.
3. **Cloudflare → Workers:** crear `casilla-de-facturas` con `worker.js` y sus
   variables: `DESTINO` = `https://api.higestio.com/api/correo-entrante/facturas`,
   `LLAVE` (como secreto) = la misma de Railway, `RESPALDO` = una dirección ya
   verificada en Email Routing (la de Gestio).
4. **Email Routing → Routing rules, subdominio `facturas`:** Catch-all → Send to
   a Worker → `casilla-de-facturas`.
5. **Probar:** mandar un correo con un XML de factura a
   `<subdominio de un negocio de prueba>@facturas.higestio.com` (el negocio
   tiene que tener su RUT anotado en Configuración) y mirar que aparezca en
   Compras, en "Llegaron a tu casilla". Comprobar también el respaldo: un correo
   a una dirección que no es de nadie tiene que llegar al `RESPALDO`. Lo que el
   Worker no pudo comprobar en local es que `message.forward` funcione después
   de haber leído `message.raw`: es lo primero que hay que ver en esta prueba.

## Lo que la protege

- **La llave.** Sin `CASILLA_LLAVE` la API contesta 503 y no entra nada; el
  Worker guarda la copia en el respaldo.
- **El RUT del negocio.** Solo entra lo que viene a nombre de ese RUT. Sin RUT
  anotado no entra nada (la pantalla lo avisa). Así, si un negocio cambia su
  subdominio y otro lo toma, las facturas del primero no le llegan al segundo.
- **El timbre.** Cada documento se revisa contra la llave con que el SII firma
  los folios: la bandeja muestra si está verificado, si es de prueba o si puede
  ser falso. Dos versiones distintas del mismo folio quedan las dos.
- **Los topes.** 100 documentos por correo, 300 KB por documento, 300 documentos
  nuevos por negocio al día, 15 MB y 200 partes por correo. Lo que pasa los topes
  va al respaldo.

## Lo que hace el negocio, una vez

En el SII, con el certificado del representante legal: Factura electrónica →
Sistema de Facturación de Mercado → Actualizar datos de la empresa → "Mail
contacto empresas" = su dirección de la casilla (la ve en Compras). Algunos
proveedores guardan el correo viejo un tiempo; mientras tanto, esas facturas se
suben a mano con "Subir XML de la factura".
