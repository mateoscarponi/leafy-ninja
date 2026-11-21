# Pendiente: publicar Leafy Ninja en leafyninja.com

Notas para continuar en una sesión local (con acceso al Chrome, donde ya hay sesión iniciada en Cloudflare e Ionos).

## Qué ya está hecho

- Rama de trabajo: `ccr-8882632a-rg6owt` (todavía no está en la rama principal).
- El juego ya dice "Leafy Ninja" en lugar de mateo.dev (logo, cartel luminoso, título y metadatos).
- Ya no hay estrellas coleccionables: solo monedas.
- Multijugador en tiempo real: `worker/index.js` (Worker + Durable Object `Room` en `/ws`) y `src/net/Multiplayer.js` (cliente). Se probó en local con dos navegadores: se ven entre sí y el contador "N online" funciona.
- El Worker `leafy-ninja` ya está publicado en la cuenta de Cloudflare: `https://leafy-ninja.pamparentals.workers.dev`. Esa versión se subió desde la nube con los archivos empaquetados dentro del Worker, porque el proxy de ese entorno bloqueaba la subida normal. En local hay que usar el flujo normal (`npm run deploy`), que pisa esa versión.
- El dominio `leafyninja.com` está comprado en Ionos y todavía usa los nameservers de Ionos.

## Qué falta

1. **Bajar la rama y comprobar que funciona en local**
   ```bash
   git fetch origin ccr-8882632a-rg6owt && git checkout ccr-8882632a-rg6owt
   npm install
   npm run dev:cf        # http://localhost:8787: abrir dos pestañas y comprobar que se ven los dos ninjas
   ```
2. **Iniciar sesión en Cloudflare y publicar**
   ```bash
   npx wrangler login
   npm run deploy
   ```
   Comprobar que `https://leafy-ninja.pamparentals.workers.dev` carga y que el multijugador funciona entre dos pestañas.
3. **Agregar `leafyninja.com` a Cloudflare.** En el dashboard: *Add a domain* → `leafyninja.com` → plan **Free**. Anotar los dos nameservers que da Cloudflare (`xxx.ns.cloudflare.com`).
4. **Cambiar los nameservers en Ionos.** En ionos.com: *Dominios y SSL* → `leafyninja.com` → *Nameservers* → *Usar nameservers personalizados* → pegar los dos de Cloudflare. Borrar los de Ionos.
5. **Esperar a que la zona quede "Active" en Cloudflare.** Suele tardar menos de una hora; puede llegar a 24.
6. **Conectar el dominio al Worker.** Agregar a `wrangler.jsonc`:
   ```jsonc
   "routes": [
     { "pattern": "leafyninja.com", "custom_domain": true },
     { "pattern": "www.leafyninja.com", "custom_domain": true }
   ]
   ```
   Correr `npm run deploy` y comprobar `https://leafyninja.com` (sitio y multijugador entre dos pestañas o dispositivos).
7. **Cerrar:** hacer commit y push de `wrangler.jsonc`, borrar este archivo y abrir un PR de la rama hacia la rama principal si se quiere.

## Límites del plan gratuito de Cloudflare

- Cada jugador manda unos 8 mensajes por segundo solo mientras se mueve; quieto, manda uno cada 4 segundos.
- La sala admite hasta 60 jugadores (`MAX_PLAYERS` en `worker/index.js`) y se dibujan como máximo 24 ninjas ajenos.
- Para un portfolio, el uso esperado está dentro del plan gratuito. Si algún día se supera, el multijugador deja de responder hasta el día siguiente, pero el juego sigue funcionando para cada visitante por separado.
