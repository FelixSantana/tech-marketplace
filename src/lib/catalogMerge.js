// Aplica la edicion de un producto sobre el catalogo recien leido del servidor.
//
// El stock es el unico campo que cambian dos actores a la vez: el admin desde el formulario y
// el servidor al completar una orden. El formulario siempre manda su stock, lo haya tocado o no,
// asi que no basta con mezclar objetos: se compara contra el producto tal como estaba al abrir
// el formulario ("original"), y solo si el admin cambio el numero se le da la razon. Si no lo
// toco, manda el valor fresco del servidor.

const entero = (n) => Math.max(0, Math.floor(Number(n) || 0));

export function mergeProductEdit(freshProducts, { id, original, data, ahora = Date.now() }) {
  const fresh = freshProducts.find((p) => p.id === id);
  // La fecha del cambio, que es lo que el mapa del sitio publica como lastmod.
  //
  // No la guardaba nadie, asi que el mapa ponia la de hoy para los 39 productos —cada dia—, y
  // eso le dice a Google algo que no es verdad. Se sella aqui, que es por donde pasan el alta y
  // la edicion de un producto, tambien cuando los datos los trajo el importador: ese rellena el
  // formulario y el guardado es el mismo.
  //
  // En ISO y no en milisegundos: se lee de un vistazo al mirar el catalogo en crudo, que es lo
  // que hace falta cuando algo va mal.
  const siguiente = { ...(fresh || {}), ...data, id, updatedAt: new Date(ahora).toISOString() };

  // Sin variantes en lo que manda el formulario, el producto deja de tenerlas. Antes se
  // conservaban las viejas porque el formulario simplemente omitia el campo.
  if (!Array.isArray(data.variants) || data.variants.length === 0) {
    delete siguiente.variants;
    delete siguiente.variantAxis;
    const tocoElStock = !original || entero(data.stockQty) !== entero(original.stockQty);
    if (fresh && !tocoElStock && !Array.isArray(fresh.variants)) siguiente.stockQty = entero(fresh.stockQty);
  } else {
    const originales = new Map((original?.variants || []).map((v) => [v.id, v]));
    const frescas = new Map((fresh?.variants || []).map((v) => [v.id, v]));
    siguiente.variants = data.variants.map((v) => {
      const antes = originales.get(v.id);
      const ahora = frescas.get(v.id);
      const tocoElStock = !antes || entero(v.stockQty) !== entero(antes.stockQty);
      return ahora && !tocoElStock ? { ...v, stockQty: entero(ahora.stockQty) } : v;
    });
    // espejos, para que una version vieja del codigo siga mostrando algo coherente
    siguiente.stockQty = siguiente.variants.reduce((s, v) => s + entero(v.stockQty), 0);
    siguiente.price = Math.min(...siguiente.variants.map((v) => Number(v.price) || 0));
  }

  return fresh ? freshProducts.map((p) => (p.id === id ? siguiente : p)) : [...freshProducts, siguiente];
}
