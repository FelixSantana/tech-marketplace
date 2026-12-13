// Los suplidores que el dueño añade desde Ajustes.
//
// POR QUÉ EXISTE: la lista de suplidores estaba escrita en el código, así que cada suplidor
// nuevo necesitaba que alguien tocara un archivo y desplegara. Para una tienda sola es
// molesto; para varias tiendas montadas sobre el mismo código es inviable, porque cada una
// compra en sitios distintos.
//
// LO QUE SE PUEDE AÑADIR AQUÍ ES SOLO WOOCOMMERCE. Un suplidor sin API necesita un patrón para
// leer el precio de su HTML, y un patrón es código: se escribe, se prueba contra una página de
// verdad y se despliega. Esos siguen yendo en SUPLIDORES, dentro de importador.cjs.
//
// LA SEGURIDAD. Antes la lista cerrada era la defensa principal contra pedirle al servidor que
// descargue direcciones internas —la de metadatos de la nube guarda credenciales—. Al abrirla,
// esa defensa pasa a ser esta comprobación más la de la IP en cada salto (esDireccionPrivada,
// en importador.cjs). Por eso aquí NO se acepta cualquier cosa:
//
//   · Tiene que ser un NOMBRE, no una IP. Una IP escrita a mano se salta la idea de "una tienda
//     pública con dominio" y es la forma directa de apuntar a algo interno.
//   · Nada de nombres de una sola etiqueta ni de dominios que solo existen puertas adentro
//     (.local, .internal, .lan, .corp...). Un `localhost` o un `servidor.interno` no es un
//     suplidor.
//   · Solo letras, dígitos, guiones y puntos. Ni guiones bajos, ni espacios, ni unicode: un
//     nombre internacional se pega en su forma punycode (xn--...), que sí pasa.
//
// Y lo que de verdad cierra el agujero: esto se aplica AL LEER, cada vez, no al guardar. Los
// ajustes son datos guardados y los datos guardados no se creen; la lista se vuelve a limpiar
// en cada importación.

const MAX_SUPLIDORES = 20;
const MAX_NOMBRE = 40;

// La moneda NO se adivina nunca: una página que enseña "$7,231.25" junto a un selector de
// USD/DOP no dice cuál está activa, y confundirlas es publicar una laptop a sesenta veces su
// precio. El dueño la elige de esta lista, a mano.
const MONEDAS = ['DOP', 'USD', 'EUR'];

// Dominios que solo existen dentro de una red. Ninguno es una tienda.
const TLD_PROHIBIDOS = new Set([
  'local', 'localhost', 'localdomain', 'internal', 'intranet', 'lan', 'corp',
  'home', 'arpa', 'test', 'example', 'invalid', 'onion',
]);

const ETIQUETA = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

// Acepta que peguen la URL entera, que es lo que va a pasar siempre.
function hostLimpio(valor) {
  let s = String(valor == null ? '' : valor).trim().toLowerCase();
  if (!s) return '';
  s = s.replace(/^[a-z][a-z0-9+.-]*:\/\//, '');     // esquema
  s = s.split('/')[0].split('?')[0].split('#')[0];  // ruta, consulta, ancla
  s = s.split('@').pop();                           // usuario:clave@
  if (s.startsWith('[')) return '';                 // IPv6 entre corchetes
  s = s.split(':')[0];                              // puerto
  s = s.replace(/\.+$/, '');                        // el punto de la raíz DNS
  s = s.replace(/^www\./, '');
  if (!s || s.length > 253) return '';
  if (/^[\d.]+$/.test(s)) return '';                // IPv4 o algo que lo parezca
  if (/[^a-z0-9.-]/.test(s)) return '';
  const partes = s.split('.');
  if (partes.length < 2) return '';
  if (!partes.every((p) => ETIQUETA.test(p))) return '';
  const tld = partes[partes.length - 1];
  if (!/^[a-z]{2,}$/.test(tld)) return '';
  if (TLD_PROHIBIDOS.has(tld)) return '';
  return s;
}

const monedaLimpia = (valor) => {
  const m = String(valor == null ? '' : valor).trim().toUpperCase();
  return MONEDAS.includes(m) ? m : '';
};

// Devuelve null si no sirve. Sin moneda no hay suplidor: es preferible que no funcione a que
// funcione con la moneda equivocada.
function limpiarSuplidor(entrada) {
  const e = entrada || {};
  const host = hostLimpio(e.host);
  if (!host) return null;
  const moneda = monedaLimpia(e.moneda);
  if (!moneda) return null;
  const nombre = String(e.nombre == null ? '' : e.nombre).trim().replace(/\s+/g, ' ').slice(0, MAX_NOMBRE) || host;
  return { host, nombre, moneda };
}

function limpiarSuplidores(lista) {
  const vistos = new Set();
  const salida = [];
  for (const entrada of Array.isArray(lista) ? lista : []) {
    const s = limpiarSuplidor(entrada);
    if (!s || vistos.has(s.host)) continue;
    vistos.add(s.host);
    salida.push(s);
    if (salida.length >= MAX_SUPLIDORES) break;
  }
  return salida;
}

const suplidoresDeAjustes = (settings) => limpiarSuplidores((settings || {}).suplidores);

module.exports = {
  MAX_SUPLIDORES, MAX_NOMBRE, MONEDAS, TLD_PROHIBIDOS,
  hostLimpio, monedaLimpia, limpiarSuplidor, limpiarSuplidores, suplidoresDeAjustes,
};
