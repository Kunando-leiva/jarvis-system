# Puesta en marcha local de JARVIS

## Requisitos

- Windows 10/11, macOS o Linux.
- Node.js 22 LTS y npm.
- Acceso a las claves de los proveedores que ya utiliza el proyecto.
- Espacio de escritura en la carpeta `backend` para SQLite y logs.

Comprobar versiones:

```bash
node --version
npm --version
```

## 1. Preparar variables de entorno

Desde PowerShell, situado en la raíz del repositorio:

```powershell
Set-Location .\backend
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
notepad .env
```

**Importante:** si ya existe `.env`, no lo reemplaces. Conservá las credenciales actuales y completá únicamente las variables que falten. No subas `.env` a GitHub ni pegues sus valores en incidencias o chats.

Revisá como mínimo:

- `JARVIS_ADMIN_PASSWORD`: contraseña nueva para entrar al panel de JARVIS. No es la contraseña de Instagram ni la de un proveedor.
- `GROQ_API_KEY`, `GEMINI_API_KEY` y/o `OPENROUTER_API_KEY`: claves de los proveedores que tengas habilitados.
- `VAULT_PATH`: ruta real del Vault de Obsidian. Debe ser accesible desde el proceso.
- `INSTAGRAM_VERIFY_TOKEN`: conserva el mismo valor que ya está configurado en Meta.
- `META_APP_SECRET`: App Secret de la aplicación Meta. Es distinto del verify token y del access token.
- `MEDIA_SIGNING_SECRET`: secreto aleatorio largo para firmar URLs de medios.
- `INSTAGRAM_ACCESS_TOKEN` y `INSTAGRAM_BUSINESS_ID`: necesarios cuando se habilite la publicación.
- `MEDIA_BASE_URL`: URL HTTPS pública que pueda servir los medios cuando se habilite la publicación.

No es necesario activar las integraciones externas para probar el panel y el flujo principal.

## 2. Instalar dependencias

Desde la carpeta `backend`:

```bash
npm ci
```

Se utiliza el lockfile versionado para instalar las versiones exactas del proyecto.

## 3. Arrancar en modo desarrollo

```bash
npm run dev
```

El servidor usa el puerto 5000 por defecto. Si está ocupado, definí `PORT` en el entorno antes de iniciar.

Abrí:

- Panel de acceso: http://localhost:5000/
- Centro de comando: http://localhost:5000/command-center.html
- Dashboard: http://localhost:5000/dashboard.html

Iniciá sesión con el valor configurado en `JARVIS_ADMIN_PASSWORD`.

## 4. Comprobar el estado

El endpoint `/health` requiere sesión autenticada. Después de iniciar sesión, verificá:

```
http://localhost:5000/health
```

Comprobá que los servicios principales estén inicializados y que `memory.status` no indique `degraded`. La base de memoria persistente se guarda en `backend/memory.db`; la memoria cognitiva usa `backend/data/memory.db`.

## 5. Integraciones deliberadamente apagadas

Para el primer arranque mantené estos valores:

```env
ENABLE_INSTAGRAM_AUTO_PUBLISH=false
ENABLE_N8N_STARTUP_TRIGGER=false
ENABLE_N8N_ACTIONS=false
ALLOW_EPHEMERAL_MEMORY=false
```

Así el inicio no publica contenido, no dispara workflows de n8n y no oculta fallos de SQLite usando memoria volátil. Las publicaciones manuales siguen siendo una acción administrativa separada y deben probarse después de verificar credenciales, cuenta y medios.

## 6. Apagar

En la terminal donde corre el servidor, presioná `Ctrl+C`. El proceso recibe SIGINT e intenta cerrar los servicios antes de salir.

## Si no arranca

1. Revisá el primer error en la terminal, no solo el último.
2. Confirmá que Node sea versión 22.
3. Confirmá que `npm ci` terminó sin errores.
4. Revisá que `VAULT_PATH` exista y que el usuario tenga permisos de escritura.
5. Confirmá que la carpeta `backend` permita crear archivos SQLite y logs.
6. No habilites los flags de publicación o n8n para solucionar un error de arranque.

Esta guía prepara el arranque local. No implica despliegue, publicación real en Instagram ni ejecución de workflows externos.
