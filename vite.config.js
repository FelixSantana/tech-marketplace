import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { writeFileSync, readFileSync, renameSync } from 'node:fs'
import { resolve } from 'node:path'
import { resolverOrigen, aplicarOrigen, resolverNombre, aplicarNombre, resolverVerificacion, aplicarVerificacion, esRegistroDns } from './scripts/dominio.mjs'
import { htmlDelPanel, ARCHIVO as ARCHIVO_PANEL, ARCHIVO_TIENDA } from './scripts/panel.mjs'

// Resuelve al compilar lo que index.html no puede saber de otra forma: el dominio del despliegue
// y el nombre de la tienda. El por que de cada uno esta en scripts/dominio.mjs.
function origenEnHtml() {
  return {
    name: 'origen-en-html',
    transformIndexHtml(html) {
      const origen = resolverOrigen(process.env)
      // En Vercel, quedarse sin dominio significa publicar la portada sin vista previa ni
      // canonica, y en silencio. Se avisa en el registro del build para que se vea al desplegar:
      // la causa casi siempre es el ajuste "Enable access to System Environment Variables"
      // apagado, y la solucion es ponerle TIENDA_URL al proyecto.
      if (!origen && process.env.VERCEL) {
        console.warn(
          '[origen-en-html] Sin dominio: ni TIENDA_URL ni VERCEL_PROJECT_PRODUCTION_URL ni VERCEL_URL.\n' +
          '                 La portada sale sin og:url, og:image ni canonical.',
        )
      }
      if (!String(process.env.TIENDA_NOMBRE || '').trim() && process.env.VERCEL) {
        console.warn(
          '[origen-en-html] Sin TIENDA_NOMBRE: el titulo y la vista previa de la portada saldran\n' +
          '                 con el marcador de posicion en vez del nombre de la tienda.',
        )
      }
      // Un codigo que no tiene la forma que usa Google se descarta, y descartarlo sin decir nada
      // deja al dueño pulsando "Verificar" en Search Console sin entender por que falla. El error
      // tipico es pegar la etiqueta entera en vez de solo el content.
      const verificacion = resolverVerificacion(process.env)
      const codigoCrudo = String(process.env.GOOGLE_SITE_VERIFICATION || '').trim()
      if (codigoCrudo && esRegistroDns(codigoCrudo)) {
        console.warn(
          '[origen-en-html] GOOGLE_SITE_VERIFICATION trae el registro DNS del metodo de DOMINIO\n' +
          '                 (google-site-verification=...). Ese codigo no sirve como etiqueta: el\n' +
          '                 metodo de dominio y el de etiqueta HTML usan codigos distintos.\n' +
          '                 El registro va en el DNS del dominio, no aqui. Para la etiqueta,\n' +
          '                 elige "Etiqueta HTML" en Search Console y pega ESE codigo.',
        )
      } else if (codigoCrudo && !verificacion) {
        console.warn(
          '[origen-en-html] GOOGLE_SITE_VERIFICATION no tiene forma de codigo de Google y se\n' +
          '                 descarta. Se espera solo el valor de content="...", no la etiqueta\n' +
          '                 entera: letras, numeros, guion y guion bajo, entre 10 y 100.',
        )
      }
      const conOrigen = aplicarOrigen(html, origen)
      const conNombre = aplicarNombre(conOrigen, resolverNombre(process.env))
      return aplicarVerificacion(conNombre, verificacion)
    },
  }
}

// El HTML del panel se escribe DESPUES de que Vite termine el suyo, a partir del resultado
// final: asi hereda los marcadores ya resueltos y las etiquetas de los paquetes compilados.
// El por que de que tenga que ser un archivo aparte, y no un cambio desde JavaScript, esta en
// scripts/panel.mjs.
function htmlDelPanelEnElBuild() {
  return {
    name: 'html-del-panel',
    apply: 'build',
    writeBundle(opciones) {
      const salida = opciones.dir || 'dist'
      const indice = resolve(salida, 'index.html')
      writeFileSync(resolve(salida, ARCHIVO_PANEL), htmlDelPanel(readFileSync(indice, 'utf8')))
      // Y el de la tienda cambia de nombre: con un index.html en la raiz, Vercel lo sirve
      // antes de mirar las reescrituras y la portada nunca pasaria por su funcion.
      renameSync(indice, resolve(salida, ARCHIVO_TIENDA))
    },
  }
}

export default defineConfig({
  plugins: [react(), origenEnHtml(), htmlDelPanelEnElBuild()],
  build: {
    // Sin esto, el minificador reescribe TODAS las consultas de medios a la sintaxis de rango:
    // `@media (max-width:760px)` sale del build como `@media (width<=760px)`. Esa forma no
    // existe antes de Safari 16.4, Chrome 104 ni Firefox 102, y un navegador que no entiende la
    // consulta no se salta una regla: se salta el bloque entero. El sitio tiene dieciocho de
    // esas consultas y ninguna clasica, asi que en un iPhone sin actualizar desde principios de
    // 2023 la tienda se veia con la maqueta de escritorio metida en 390px: el panel, la
    // cuadricula, el detalle y las fichas, todo.
    //
    // No vale ponerlo en browserslist: ahi no lo lee nadie —se comprobo, el CSS salia con el
    // mismo hash—. Es este ajuste el que manda sobre el CSS.
    //
    // Solo toca al CSS. El JavaScript del sitio ya funciona en esos navegadores: lo mas nuevo
    // que lleva el paquete son `??=`, `||=` y `&&=`, que estan desde Safari 14.
    cssTarget: ['chrome87', 'edge88', 'firefox78', 'safari14'],
  },
})
