// Sacar la marca del nombre que el dueño ya escribió.
//
// Google avisa de los productos sin marca, y llenarla a mano en un catálogo de sesenta es una
// tarde perdida. Pero la marca casi siempre YA está escrita: "Headset Gamer Fantech HQ53",
// "Monitor Dahua LM22-A200Y", "Impresora Epson L1250". Esto no inventa nada; lee lo que hay.
//
// POR QUE PROPONE Y NO ESCRIBE SOLO. Una marca equivocada en los datos estructurados es peor
// que ninguna: le dice a Google y al comprador algo falso sobre quién fabricó el aparato, y
// Google penaliza justamente eso. Así que esto devuelve propuestas y el dueño las mira. Son
// cinco segundos de lectura y el que sabe qué vende es él.
//
// LO AMBIGUO NO SE PROPONE, y es la mitad del valor de esto:
//
//   "MOUSE DELL/HP ORIGINALES"  -> dos marcas, no hay una. Silencio.
//   "CABLE HDMI"                -> HDMI es un estándar, no un fabricante.
//   "TECLADO USB VARIOS MODELOS"-> varios modelos de varias marcas.
//   "Aipods Pro 3 Certificados" -> NO es Apple. Decir Apple sería mentir sobre el fabricante
//                                  de un producto que no es suyo, y eso ya no es un aviso de
//                                  Google: es un problema de verdad.

// Marcas del mercado de informática. No son datos de esta tienda —cualquiera que venda
// computadoras se encuentra las mismas—, y a esta lista se le suman solas las que el dueño ya
// haya escrito en otros productos, que es como la tienda que vende algo raro se cubre sola.
export const MARCAS_CONOCIDAS = [
  'Acer', 'Agiler', 'Aokia', 'AOC', 'Apple', 'ASUS', 'Benq', 'Brother', 'Canon', 'Chargeworx',
  'Corsair', 'Dahua', 'Dell', 'Epson', 'Fantech', 'Gigabyte', 'Hikvision', 'Havit', 'HP',
  'Huawei', 'Intel', 'Kingston', 'Lenovo', 'LG', 'Logitech', 'Microsoft', 'MSI', 'Pantum',
  'Philips', 'Razer', 'Redragon', 'Samsung', 'Sandisk', 'Seagate', 'Sony', 'TP-Link', 'Toshiba',
  'Venlogic', 'Western Digital', 'Xiaomi', 'XCON', 'Xtech', 'ViewSonic',
];

// Palabras que PARECEN marca y no lo son: estándares, conectores y formatos. Sin esta lista,
// "CABLE HDMI" saldría con marca HDMI y "DISCO DURO SATA 1TB" con marca SATA.
const NO_SON_MARCAS = ['hdmi', 'usb', 'vga', 'sata', 'displayport', 'wifi', 'bluetooth', 'rgb', 'atx', 'ssd', 'hdd', 'led', 'pos', 'tws'];

// Señales de que el producto no tiene UNA marca. Un nombre con cualquiera de estas se deja en
// paz aunque dentro aparezca algo que suene a fabricante.
const ES_SURTIDO = /\b(varios|variados|surtidos?|mixtos?|modelo\s+mixto|gen[eé]ricos?)\b/i;

const sinTildes = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normal = (s) => sinTildes(s).toLowerCase();

// Un nombre de marca dentro de un texto, respetando los límites de palabra. "HP" no debe casar
// dentro de "SHARP", ni "LG" dentro de "ALGO".
function apareceEn(texto, marca) {
  const m = normal(marca).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^a-z0-9])${m}([^a-z0-9]|$)`, 'i').test(normal(texto));
}

// La lista contra la que se busca: las conocidas más las que el dueño ya usó. Las suyas van
// primero, porque si escribió una marca rara es que la vende de verdad.
export function marcasDisponibles(productos) {
  const suyas = [];
  for (const p of (Array.isArray(productos) ? productos : [])) {
    const m = String((p && p.marca) || '').trim();
    if (m && !suyas.some((x) => normal(x) === normal(m))) suyas.push(m);
  }
  const resto = MARCAS_CONOCIDAS.filter((c) => !suyas.some((x) => normal(x) === normal(c)));
  return [...suyas, ...resto];
}

// La marca que se lee en un nombre, o '' si no hay una sola clara.
export function marcaEnNombre(nombre, marcas) {
  const texto = String(nombre || '');
  if (!texto.trim() || ES_SURTIDO.test(sinTildes(texto))) return '';
  // Una barra entre dos marcas —"DELL/HP"— significa "de una o de otra", no una marca.
  const encontradas = (marcas || MARCAS_CONOCIDAS)
    .filter((m) => !NO_SON_MARCAS.includes(normal(m)))
    .filter((m) => apareceEn(texto, m));
  if (encontradas.length !== 1) return '';
  return encontradas[0];
}

// Lo que se le propone al dueño: un producto, su nombre y la marca que se leyó. Solo los que no
// tienen marca puesta; lo que él ya escribió no se toca ni se discute.
export function propuestasDeMarca(productos) {
  const marcas = marcasDisponibles(productos);
  const fuera = [];
  const dentro = [];
  for (const p of (Array.isArray(productos) ? productos : [])) {
    if (!p || !p.id || p.esServicio) continue;
    if (String(p.marca || '').trim()) continue;
    const marca = marcaEnNombre(p.name, marcas);
    if (marca) dentro.push({ id: p.id, nombre: p.name, marca });
    else fuera.push({ id: p.id, nombre: p.name });
  }
  return { propuestas: dentro, sinMarca: fuera };
}
