// Control de version del catalogo, sin HTTP ni Redis, para poder probarlo.
//
// Todo el catalogo vive en una sola clave y cada escritura la reemplaza completa. Sin control,
// un panel abierto hace rato podia guardar su copia vieja encima de un descuento de stock hecho
// al completar una orden, y esa venta no se volvia a restar nunca. Con version, el servidor
// rechaza cualquier guardado que no parta de la ultima version conocida.

function catalogVersion(catalog) {
  const v = Number(catalog && catalog.version);
  return Number.isInteger(v) && v >= 0 ? v : 0;
}

// Ajustes que NO salen en la respuesta publica de /api/catalog.
//
// Ese GET no pide token —la tienda tiene que poder pintarse sin iniciar sesion— y devolvia
// `settings` entero tal como estaba guardado. En produccion eso incluia `pin`, cuatro digitos
// que quedaron de una version anterior del panel: hoy no los lee ni una linea de este codigo,
// pero cualquiera que abriera /api/catalog en el navegador los veia.
//
// Es una lista negra y no una blanca a proposito, aunque una blanca seria mas segura: el panel
// lee este mismo GET y necesita `cotizacion`, `envio`, `cupones` y lo que se añada mañana.
// Filtrar por lo conocido dejaria al panel sin los campos nuevos cada vez, y —peor— el panel
// guarda lo que leyo, asi que un campo que no viniera en la lectura se borraria del almacen al
// siguiente guardado. Separar la lectura publica de la del panel es la solucion de verdad; va
// anotada como pendiente y pide tocar tambien saveCatalog.
const AJUSTES_INTERNOS = ['pin'];

// Lo que se responde a quien no ha iniciado sesion.
function catalogoPublico(data) {
  if (!data || !data.settings) return data;
  const settings = { ...data.settings };
  for (const campo of AJUSTES_INTERNOS) delete settings[campo];
  return { ...data, settings };
}

// incoming.version es la version que el panel cargo, no la que quiere escribir.
// Un catalogo sin version (el de produccion antes de este cambio) cuenta como version 0.
//
// Los ajustes internos se rescatan de lo guardado: como el panel ya no los recibe en la lectura,
// tampoco los manda de vuelta al guardar, y sin esto el primer guardado despues de este cambio
// los borraria del almacen. Borrar un dato del dueño sin que el lo pida no es cosa nuestra; que
// deje de publicarse si lo es.
function prepareCatalogWrite(stored, incoming) {
  const actual = catalogVersion(stored);
  if (stored && catalogVersion(incoming) !== actual) throw new Error('CATALOG_CONFLICT');
  const settings = { ...(incoming && incoming.settings) };
  const previos = (stored && stored.settings) || {};
  for (const campo of AJUSTES_INTERNOS) {
    if (!(campo in settings) && campo in previos) settings[campo] = previos[campo];
  }
  return { ...incoming, settings, version: actual + 1 };
}

// Para escrituras que hace el propio servidor, como el descuento al completar una orden.
function bumpVersion(catalog) {
  return { ...catalog, version: catalogVersion(catalog) + 1 };
}

module.exports = { catalogVersion, prepareCatalogWrite, bumpVersion, catalogoPublico, AJUSTES_INTERNOS };
