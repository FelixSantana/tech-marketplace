// A QUE CATEGORIA DE ESTA TIENDA PERTENECE LO QUE ACABA DE ENTRAR POR EL IMPORTADOR.
//
// El importador trae `categoriaOrigen`, que es como la llama el suplidor, y el panel solo la
// usaba cuando el nombre coincidia LETRA POR LETRA con una categoria propia. Eso acierta de
// casualidad: el suplidor dice "Laptops y Notebooks", "Computadoras / Portatiles" o "Audio y
// Video", y esta tienda dice "Laptops". El resultado practico era que casi todo lo importado
// caia sin categoria y habia que elegirla a mano en cada producto.
//
// LO QUE ESTE MODULO NO HACE, que importa tanto como lo que hace:
//
//   - No inventa categorias. Solo propone una de las que la tienda YA tiene. Traer las del
//     suplidor llenaria el menu de la vitrina con nombres ajenos.
//   - No adivina cuando no sabe. Devuelve '' y el dueño elige. Una categoria equivocada es
//     peor que ninguna: el producto aparece donde nadie lo busca y el dueño no se entera.
//   - No decide por el dueño. Esto rellena un formulario que el revisa antes de guardar.
//
// Y no se ata a las categorias de ESTA tienda. Las pistas apuntan a una palabra corriente
// —"laptop", "monitor"—, y esa palabra se busca entre las categorias que tenga la tienda que
// sea. Una tienda que llame "Portatiles" a sus laptops no encontrara nada con la pista
// "laptop", y entonces no se propone nada, que es lo correcto.

const sinAcentos = (v) => String(v == null ? '' : v).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const normal = (v) => sinAcentos(v).toLowerCase().replace(/\s+/g, ' ').trim();

// Cada entrada: la palabra corriente del tipo de producto, y las pistas que lo delatan en el
// nombre. Las pistas incluyen modelos de linea entera —OptiPlex, EliteDesk, ThinkCentre son
// siempre CPU de escritorio— porque el nombre de un equipo usado muchas veces no dice "CPU".
//
// No hay entrada para teclados ni para audifonos a proposito: son el tipo de cosa que una
// tienda mete en "Accesorios" y otra en su propia categoria, y mandarlos a "Accesorios" seria
// adivinar. Sin entrada, el dueño elige.
export const PISTAS = [
  // Un servicio va primero porque su nombre lleva dentro el aparato sobre el que se presta:
  // "Mantenimiento de CPU de escritorio" no es una CPU. Como la pista que aparece antes gana,
  // y el verbo va delante, basta con tenerla en la lista.
  { palabra: 'servicio', pistas: ['mantenimiento', 'reparacion', 'instalacion', 'configuracion', 'soporte tecnico', 'asesoria', 'desarrollo de'] },
  // Sin "portatil": es un adjetivo antes que un sustantivo, y un suplidor que llama a su
  // seccion "Energia portatil" mandaba los power bank a Laptops. Lo mismo valdria para "bocina
  // portatil" o "disco portatil". Los nombres reales dicen "Laptop" o "Notebook".
  //
  // Las lineas que son siempre portatiles. Un equipo usado se anuncia por su modelo —"Dell
  // Latitude 5320 ... 256GB SSD"— y no dice "laptop" por ninguna parte; sin esto, la pista que
  // ganaba era "ssd" y la laptop acababa en Discos.
  { palabra: 'laptop', pistas: ['laptop', 'notebook', 'macbook', 'chromebook', 'latitude', 'thinkpad', 'probook', 'elitebook', 'inspiron', 'vostro', 'ideapad', 'pavilion', 'vivobook', 'zenbook'] },
  { palabra: 'all in one', pistas: ['all in one', 'all-in-one', 'aio'] },
  { palabra: 'tablet', pistas: ['tablet', 'ipad'] },
  { palabra: 'cpu', pistas: ['cpu', 'optiplex', 'elitedesk', 'prodesk', 'thinkcentre', 'desktop', 'torre'] },
  { palabra: 'monitor', pistas: ['monitor', 'pantalla'] },
  { palabra: 'impresora', pistas: ['impresora', 'printer', 'multifuncional', 'plotter', 'escaner'] },
  { palabra: 'disco', pistas: ['disco duro', 'disco solido', 'disco', 'ssd', 'hdd', 'nvme', 'm.2', 'memoria usb', 'pendrive'] },
  { palabra: 'cargador', pistas: ['cargador', 'fuente de poder', 'fuente', 'adaptador de corriente'] },
  { palabra: 'case', pistas: ['case', 'gabinete', 'chasis'] },
  { palabra: 'silla', pistas: ['silla', 'butaca'] },
  { palabra: 'bocina', pistas: ['bocina', 'parlante', 'altavoz', 'speaker', 'soundbar'] },
  { palabra: 'red', pistas: ['router', 'switch de red', 'access point', 'repetidor', 'modem', 'antena wifi'] },
  { palabra: 'mouse', pistas: ['mouse', 'raton'] },
  { palabra: 'cable', pistas: ['cable'] },
  // Los que abajo no tienen categoria en la tienda de ejemplo —sus teclados y audifonos viven
  // en "Accesorios"— pero si la tienen en otras. Estan aqui porque no cuestan nada: si nadie
  // se llama asi, no se propone y el dueño elige, igual que antes.
  { palabra: 'ventilador', pistas: ['fan cooler', 'cooler', 'ventilador', 'disipador'] },
  { palabra: 'teclado', pistas: ['teclado', 'keyboard'] },
  { palabra: 'audifono', pistas: ['audifono', 'auricular', 'headset', 'headphone', 'earbuds'] },
  { palabra: 'microfono', pistas: ['microfono', 'microphone'] },
  { palabra: 'camara', pistas: ['camara web', 'webcam', 'camara de seguridad'] },
  { palabra: 'memoria', pistas: ['memoria ram', 'modulo ddr'] },
];

// Lo que es varias cosas a la vez no tiene UNA categoria. "COMBO DELL TECLADO Y MOUSE" acababa
// en Mouse solo porque esa pista aparecia antes; el dueño lo tiene en Accesorios, que es una
// decision suya sobre como vende el paquete, no algo que se deduzca del nombre.
const ES_VARIAS_COSAS = /^\s*(combo|kit|set|paquete|bundle|pack)\b/i;

// La pista que aparece ANTES en el nombre gana, no la primera de la lista.
//
// Un nombre de producto empieza por lo que la cosa es y sigue con sus detalles: "MONITOR DELL
// 22 - HDMI, VGA" es un monitor que trae HDMI, no un cable. "Laptop Dell ... SSD 256GB" es una
// laptop con un disco dentro, no un disco. Mirar la posicion resuelve esa familia entera de
// confusiones sin una sola regla especial.
//
// Se exige que la pista empiece y acabe en frontera de palabra, o "case" casaria dentro de
// "Carcasa" y "red" dentro de "Redragon", que es una marca de teclados. La unica letra que se
// admite pegada al final es una `s`: el dueño escribe "FUENTES 12.2" y el suplidor "Laptops y
// Notebooks", y exigir el singular exacto dejaba fuera media lista.
//
// Y una pista que viene detras de "para" o de "compatible con" habla de con QUE funciona el
// producto, no de lo que es. "Fan Cooler Havit – Laptops de 14 a 17" es un ventilador para
// laptops, y acababa en Laptops; "Maletin para laptop" y "Cargador para tablet" son la misma
// trampa. Se mira lo que hay justo antes de la pista.
const COMPATIBILIDAD = /\b(para|compatible con|apto para|sirve para)\s*$/;

function palabraDelNombre(texto) {
  const t = normal(texto);
  if (!t || ES_VARIAS_COSAS.test(String(texto || ''))) return '';
  let mejor = '';
  let donde = Infinity;
  for (const { palabra, pistas } of PISTAS) {
    for (const pista of pistas) {
      const re = new RegExp(`(^|[^a-z0-9])(${pista.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')})s?([^a-z0-9]|$)`, 'g');
      for (let m = re.exec(t); m; m = re.exec(t)) {
        const i = m.index + m[1].length;
        if (i >= donde) break;                          // ya hay una mas temprana
        if (COMPATIBILIDAD.test(t.slice(0, i))) continue; // habla de compatibilidad, no de que es
        donde = i; mejor = palabra;
        break;
      }
    }
  }
  return mejor;
}

// De la palabra corriente a una categoria que esta tienda tenga de verdad.
//
// Casa por prefijo en las dos direcciones para no pelearse con el plural: "laptop" encuentra
// "Laptops", y "cables" encuentra "Cable". Una sola, o ninguna: si dos categorias empiezan
// igual —"Cases" y "Cascos"— no hay forma de saber cual queria el dueño.
function categoriaQueEmpiezaIgual(palabra, categorias) {
  if (!palabra) return '';
  const p = normal(palabra);
  const hallados = categorias.filter((c) => {
    const n = normal(c);
    return n && (n.startsWith(p) || p.startsWith(n));
  });
  return hallados.length === 1 ? hallados[0] : '';
}

const nombresDe = (categorias) => (Array.isArray(categorias) ? categorias : [])
  .map((c) => String((c && c.name) || c || '').trim())
  .filter(Boolean);

/**
 * La categoria que se propone para un producto importado, o '' si no se sabe.
 *
 * El orden es deliberado:
 *   1. La categoria del suplidor, si se llama igual que una propia. Es un dato explicito de
 *      quien vende el producto, y gana sobre cualquier deduccion nuestra.
 *   2. El nombre del producto. Es lo que el propio producto dice que es.
 *   3. La categoria del suplidor interpretada. Va la ultima porque es la mas floja: un
 *      suplidor que mete todo en "Computadoras" mandaria un mouse a la categoria equivocada,
 *      y conviene que el nombre haya tenido su turno antes.
 */
export function categoriaPropuesta(nombre, categoriaOrigen, categorias) {
  const propias = nombresDe(categorias);
  if (!propias.length) return '';

  const origen = normal(categoriaOrigen);
  const exacta = propias.find((c) => normal(c) === origen);
  if (origen && exacta) return exacta;

  return categoriaQueEmpiezaIgual(palabraDelNombre(nombre), propias)
    || categoriaQueEmpiezaIgual(palabraDelNombre(categoriaOrigen), propias);
}

/** De donde salio la propuesta, para decirselo al dueño en el formulario. */
export function origenDeLaPropuesta(nombre, categoriaOrigen, categorias) {
  const propias = nombresDe(categorias);
  const origen = normal(categoriaOrigen);
  if (origen && propias.some((c) => normal(c) === origen)) return 'suplidor';
  if (categoriaQueEmpiezaIgual(palabraDelNombre(nombre), propias)) return 'nombre';
  if (categoriaQueEmpiezaIgual(palabraDelNombre(categoriaOrigen), propias)) return 'suplidor';
  return '';
}
