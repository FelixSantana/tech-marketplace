// El mensaje que se le enseña al dueño cuando una llamada al panel falla.
//
// Existe porque "No se pudieron cargar las órdenes" es verdad y no sirve de nada: no dice si
// la tienda está caída, si hay que esperar o si lo único que pasa es que caducó la sesión. Un
// 401 es justo ese último caso, y es el más frecuente de todos —el token dura unos días— y el
// único que la persona puede arreglar en dos segundos si se lo dicen.
export function mensajeDeFallo(respuesta, datos, porDefecto) {
  const d = datos || {};
  const codigo = respuesta && respuesta.status;
  if (codigo === 401) return 'Tu sesión caducó. Cierra el panel y vuelve a entrar.';
  if (d.error === 'ADMIN_NOT_CONFIGURED') return 'La cuenta de administrador aún no está configurada.';
  if (d.error === 'DB_NOT_CONNECTED') return 'La base de datos no está conectada. Revisa las variables del proyecto en Vercel.';
  if (codigo === 429) return 'Demasiadas peticiones seguidas. Espera un momento y vuelve a intentarlo.';
  if (codigo >= 500) return 'El servidor falló al responder. Inténtalo de nuevo en un momento.';
  return d.message || d.error || porDefecto;
}
