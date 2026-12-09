# Montar una tienda para un cliente nuevo

Cada cliente es una **instalación independiente**: el mismo repositorio, pero su propio proyecto
de Vercel, su propia base de datos, su propio almacén de fotos y su propio dominio. Los datos de
un cliente son físicamente inalcanzables desde la tienda de otro.

Un `git push` a este repositorio actualiza a **todos** los clientes a la vez, porque todos los
proyectos apuntan aquí. Eso es la ventaja y también el cuidado: un cambio mal probado llega a
todos. Probar en la tienda propia antes de empujar.

Tiempo real: unos 20 minutos la primera vez, 10 cuando ya le hayas cogido el ritmo.

---

## 1. Crear el proyecto en Vercel

1. **Add New → Project** → importar **este mismo repositorio**.
2. Nombre del proyecto: `tienda-<cliente>`.
3. No toques la configuración de compilación: `vercel.json` ya la trae.
4. **No despliegues todavía** — sin base de datos la tienda arranca, pero vacía. Da igual si lo
   haces; en el paso 4 se vuelve a desplegar.

## 2. Base de datos (Redis)

1. En el proyecto → **Storage → Create Database → Redis** (Upstash).
2. Región: la más cercana al cliente.
3. Conéctala al proyecto en **Production**. Inyecta sola `KV_REST_API_URL` y `KV_REST_API_TOKEN`.

Sin base de datos, todos los endpoints responden `503 DB_NOT_CONNECTED`. Es la primera señal a
mirar si algo no va.

## 3. Almacén de fotos (Blob)

1. **Storage → Create Database → Blob**.
2. **El acceso tiene que ser `Public`.** No se puede cambiar después: ni el modo de acceso ni la
   región. En un almacén privado cada lectura exige autenticación, habría que servir cada foto
   desde una función —pagando cómputo por miniatura y perdiendo el CDN— y WhatsApp no podría leer
   la imagen al compartir un producto.
3. Conéctalo al proyecto. Inyecta `BLOB_STORE_ID`; la autenticación va por OIDC, con la identidad
   del propio despliegue. **No hace falta ningún token de lectura-escritura.**

Si `/api/upload` responde `BLOB_NOT_CONFIGURED` con el almacén ya conectado, falta redesplegar:
una variable nueva no llega a un despliegue que ya estaba corriendo.

## 4. Variable de recuperación

**Settings → Environment Variables → Add**, en **Production**:

- `ADMIN_RESET_SECRET` — un valor largo y distinto **para cada cliente**. Genéralo así:

  ```bash
  node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"
  ```

Guárdalo donde guardes las contraseñas. Es la única forma de recuperar el panel si el cliente
olvida su clave, y no caduca nunca: quien lo tenga puede borrar la cuenta de administrador.

Ahora sí: **Deployments → Redeploy**, para que el despliegue tome las tres variables.

### Nombre de la tienda para la portada

Añade también, en **Production**:

- `TIENDA_NOMBRE` — el nombre del negocio, tal cual (`Repuestos La Romana`).

El `<title>` y la vista previa de la **portada** se resuelven al compilar, y Ajustes vive en la
base de datos, que solo se lee al ejecutar. Sin esta variable la portada sale como "Mi tienda", y
el registro del build lo avisa. Al compartir un **producto** no hace falta: esa página la sirve una
función que lee el nombre real de Ajustes.

Si cambias el nombre de la tienda más adelante, cambia también esta variable y vuelve a desplegar.

### El nombre de las claves de la base de datos

Opcional, y **solo en una tienda nueva, antes del primer pedido**:

- `TIENDA_PREFIJO` — con qué empieza el nombre de cada clave en Redis (`acme_`, `repuestoslr_`).
  Solo letras, números y guion bajo. Por defecto es `synaptic_`.

Cada tienda tiene su propia base de datos, así que esto no separa a dos clientes: sirve para que
en el panel de Redis las claves se llamen como el negocio y no como la primera tienda que se hizo
con esta plantilla.

**No lo cambies en una tienda que ya está funcionando.** Cambiar el prefijo no mueve los datos:
los deja donde están, con un nombre que ya nadie lee. La tienda arrancaría vacía —sin catálogo,
sin pedidos y sin la cuenta de administrador— con todo todavía guardado al lado.

### Que Google encuentre la tienda

Una vez desplegada, date de alta en **Google Search Console** y envíale el mapa del sitio. Sin
eso Google acaba encontrándola igual, pero tarda semanas en vez de días.

1. Entra en `search.google.com/search-console` y **añade una propiedad** del tipo *Prefijo de URL*
   con el dominio de la tienda.
2. Elige verificar con **etiqueta HTML**. Google te da algo como
   `<meta name="google-site-verification" content="aBc123_xyz..." />`. **Copia solo el `content`**,
   no la etiqueta entera.
3. En Vercel → Settings → Environment Variables, en **Production**, añade:
   - `GOOGLE_SITE_VERIFICATION` — ese código.
4. **Redesplegar**, y luego pulsar *Verificar* en Search Console.
5. Ya verificado: **Sitemaps** → escribe `sitemap.xml` → Enviar.

Si la variable no está, la etiqueta no se publica: una de verificación vacía le dice a Google que
alguien lo intentó y no pudo.

### El dominio de la vista previa, si hace falta

Normalmente **no hay que tocar nada**: el dominio que llevan `og:url`, `og:image` y `canonical`
lo resuelve el build desde `VERCEL_PROJECT_PRODUCTION_URL`, que Vercel pone solo.

La excepción es el ajuste **Settings → Environment Variables → "Enable access to System
Environment Variables"**. Si está apagado, esa variable llega vacía y la portada sale sin vista
previa ni canónica — en el registro del build queda el aviso `[origen-en-html] Sin dominio`. Se
arregla encendiendo el ajuste, o poniendo la variable a mano:

- `TIENDA_URL` — el dominio de la tienda, con o sin `https://` (`repuestos-lr.com.do`).

Comprobación, con la tienda ya desplegada:

```bash
curl -s https://<dominio-del-cliente>/ | grep -E 'og:url|canonical'
```

Tiene que salir el dominio del cliente. Si sale el de otra tienda, el despliegue es viejo:
redesplegar.

## 5. Crear la cuenta del cliente

1. Abre `https://<proyecto>.vercel.app/admin`.
2. Sale la pantalla de creación de cuenta (no hay ninguna todavía).
3. Créala **con el correo del cliente**, y que la contraseña la escriba él. Tú no necesitas su
   contraseña: para mantenimiento te basta su token de sesión, que caduca a los 7 días.

## 6. Dejar la tienda con su cara

Todo esto se hace desde **Ajustes**, sin tocar código:

- **Color de marca**: el color de los botones, la barra superior, la barra de categorías y el pie.
  Pega el hexadecimal del cliente o elígelo con el selector. Déjalo vacío para el de la plantilla.
  El color del texto encima se calcula solo, para que se lea tanto si el color es claro como si es
  oscuro.
- Logo, nombre de la tienda, frase corta, número de WhatsApp y moneda. **Sube el logo aunque sea
  provisional**: de él salen la imagen que se ve al compartir la tienda por WhatsApp y los iconos
  de la aplicación instalable. Sin logo, ahí sigue saliendo la imagen de Synaptic. Ajustes enseña
  una vista previa de cómo queda antes de guardar; si cambias el nombre de la tienda, vuelve a
  subir el logo para que la imagen lo recoja.
- **Datos del negocio**: RNC, dirección, horario, cobertura, correo y formas de pago.
- **Entrega y envío**: zonas y precios, o retiro en tienda.
- Cupones, si los quiere.

Luego carga los productos desde la pestaña **Agregar**. Consejo que vale dinero: que los nombres
lleven las especificaciones dentro —"Laptop Dell Latitude E7450 Core i7 5ta Gen – 16GB RAM"—,
porque es como busca la gente en Google.

## 7. Dominio

**Settings → Domains** → añadir el dominio del cliente. **Que el dominio lo compre y lo pague él,
a su nombre.** Te ahorra una discusión incómoda el día que decida irse, y es lo correcto.

---

## Lo que todavía está atado a la tienda de Synaptic

Nada que se vea. Montar una tienda nueva no toca el repositorio: todo sale de Ajustes y de las dos
variables del proyecto en Vercel.

Lo único que queda es que las claves de Redis llevan el prefijo `synaptic_`
(`synaptic_catalog`, `synaptic_admin`…). Como cada cliente tiene su propia base de datos, no mezcla
nada con nadie: solo confunde al leerlo. Ver la sección 13 del `HANDOFF.md`.

Dos detalles que conviene saber, y que son decisiones, no olvidos:

- El fondo de la imagen con la que se comparte la tienda, y el del manifiesto, siguen en negro sea
  cual sea el color de marca. Son superficie, no marca: una vista previa pintada del color de la
  casa se ve peor, no mejor.
- Si el logo del cliente es oscuro y está pensado para fondo blanco, se verá mal sobre ese negro.
  En ese caso, pídele una versión clara del logo.

## Costes

- **Vercel Hobby no permite uso comercial.** Al cobrar hace falta Pro: es un coste fijo tuyo, no
  por cliente, y cubre todos los proyectos.
- **Upstash** y **Blob** se pagan por uso; una tienda pequeña cabe en el nivel gratuito.
- El dominio lo paga el cliente.

El coste marginal de un cliente más es casi cero. Por eso el modelo que se sostiene es cobrar la
instalación una vez más una mensualidad de mantenimiento — y **vender el servicio, no el código**.
