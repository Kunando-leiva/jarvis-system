# Protección contra publicaciones duplicadas en Instagram

## Qué protege

Todas las llamadas a `InstagramPublishService.publishMedia()` pasan por un registro persistente en:

`<VAULT_PATH>/Instagram_Content/.publication-state/`

Cada contenido obtiene una clave estable. Las publicaciones programadas usan la ruta del archivo Markdown, mientras que las publicaciones directas del agente usan la ruta del medio generado.

El registro usa un bloqueo exclusivo por clave y estados persistentes:

- `processing`: una solicitud tomó el bloqueo.
- `published`: Meta devolvió un `postId`; los reintentos devuelven el mismo resultado sin volver a publicar.
- `unknown`: ocurrió un error durante el envío o la confirmación. Se bloquea el reintento automático porque Instagram podría haber aceptado la publicación.
- `failed`: reservado para un reintento autorizado manualmente después de verificar que no existe publicación.

No se elimina el registro al mover el Markdown a `Publicados`.

## Pruebas automáticas

Desde `backend`:

```powershell
npm test
```

Las pruebas del ledger verifican deduplicación persistente, solicitudes simultáneas, resultado ambiguo y claves independientes. No llaman a Instagram ni necesitan credenciales.

## Prueba funcional controlada

1. Hacer backup del vault.
2. Reiniciar JARVIS para cargar la rama nueva.
3. Generar un contenido de prueba que se publique una sola vez.
4. Ejecutar nuevamente `/publish` sobre el mismo archivo generado.
5. Verificar que JARVIS devuelva el mismo `postId` y que no aparezca una segunda publicación en Instagram.

La segunda ejecución debe indicar `alreadyPublished: true` en el resultado interno. La interfaz puede mostrar el mismo mensaje de publicación exitosa porque reutiliza el resultado original.

No usar un contenido importante para esta prueba. La primera ejecución sí crea una publicación real.

## Revisar registros bloqueados

Desde `backend`:

```powershell
node scripts/instagram-publication-ledger.js list
```

Si un proceso se interrumpe durante una publicación, el registro puede quedar en `processing` o `unknown`. No se reintenta automáticamente.

Para resolverlo:

1. Detener JARVIS.
2. Revisar Instagram y confirmar si el contenido fue publicado.
3. Si fue publicado, ejecutar:

```powershell
node scripts/instagram-publication-ledger.js confirm-published <keyHash> <postId> [mediaId]
```

4. Solo si se confirmó que NO fue publicado, ejecutar:

```powershell
node scripts/instagram-publication-ledger.js confirm-not-published <keyHash>
```

5. Volver a iniciar JARVIS.

El `keyHash` se obtiene con el comando `list`. Nunca usar `confirm-not-published` por intuición: primero verificar el perfil de Instagram.

## Límites conocidos

La API de Instagram no ofrece una clave de idempotencia para `media_publish`. Por eso, ante una respuesta ambigua, el sistema bloquea el reintento y exige reconciliación manual. Esto evita duplicados a costa de requerir intervención cuando no se puede saber si Meta aceptó la publicación.


## Monitor de publicaciones programadas

El monitor de Instagram se ejecuta cada cinco minutos en la zona horaria
`America/Argentina/Buenos_Aires`, independientemente de
`ENABLE_INSTAGRAM_AUTO_PUBLISH`.

En cada ciclo inspecciona todos los Markdown de
`Instagram_Content/Programados` y clasifica el contenido:

- `eligible`: ya llegó su fecha y está dentro de la ventana automática.
- `future`: todavía no llegó su fecha.
- `overdue`: quedó pendiente más allá de `INSTAGRAM_MAX_LATE_MINUTES`
  (30 minutos por defecto). Se conserva y se informa para recuperación manual.
- `invalid`: frontmatter, fecha o medio inválido. Se conserva y se informa.

El endpoint `GET /api/scheduled-content` expone estas categorías y un resumen.
La respuesta conserva `contenido` como lista de publicaciones elegibles para
no romper consumidores existentes.

El monitor no publica cuando `ENABLE_INSTAGRAM_AUTO_PUBLISH=false`.
Cuando la variable vale `true`, publica como máximo una pieza elegible por
ciclo, en orden cronológico. Las publicaciones antiguas no se descartan ni se
publican automáticamente fuera de la ventana: se pueden recuperar de forma
individual con la acción manual que envía su `filePath` a
`POST /api/publish-all-pending`. Esa ruta exige identificar un único archivo
dentro de `Programados`.

## Identidad estable de una publicación

La clave idempotente representa una intención de publicación, no el archivo multimedia:

- Las publicaciones programadas nuevas guardan `publication_id` UUID en el frontmatter.
- El backend genera el UUID cuando el cliente no envía uno válido. Los formularios antiguos siguen funcionando.
- `publishMedia` prioriza `options.publicationId` y luego `metadata.publication_id`; conserva las claves por ruta como fallback para publicaciones antiguas.
- El agente de video asigna un ID al generar una imagen o video y reutiliza ese mismo ID en su publicación manual o automática. El ID también se incluye en el payload de sus acciones para que una interfaz pueda conservarlo al programar ese mismo contenido.
- Reutilizar el mismo archivo con un ID distinto representa una publicación nueva y legítima.

Los Markdown antiguos sin `publication_id` mantienen el comportamiento anterior basado en su ruta de archivo. No se deben asignar IDs en lote a contenido antiguo mientras JARVIS esté ejecutándose.
