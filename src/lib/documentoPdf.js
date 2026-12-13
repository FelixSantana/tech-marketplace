// El dibujo de los documentos de la tienda: cotizaciones y facturas.
//
// Las dos cosas son el MISMO papel con otro titulo y otras filas: mismo membrete, mismo bloque
// de cliente, misma tabla de seis columnas, mismos totales a la derecha. Tenerlo dos veces
// significaria que un arreglo de maquetacion se hace dos veces y se olvida una.
//
// Aqui vive el dibujo y nada mas. Quien sabe que es una cotizacion o que es una factura son
// cotizacionPdf.js y facturaPdf.js, que arman la descripcion y se la pasan a pdfDeDocumento.
//
//
// Se dibuja aqui y no en el servidor por dos razones. Una: el plan de Vercel de esta tienda
// permite 12 funciones y ya hay 12, asi que una ruta nueva para esto habria obligado a fusionar
// dos de las que ya estan. Dos: dibujarlo en el navegador es gratis —no hay viaje de ida y
// vuelta, no hay nada que pueda caerse en produccion— y el archivo sale del telefono del dueño
// listo para mandarlo por WhatsApp.
//
// jsPDF entra por `import()` dinamico a proposito: asi queda en su propio trozo y NO viaja en lo
// que descarga un visitante de la tienda, que es quien no va a cotizar nunca. Pesa mas que todo
// el resto de la aplicacion junta y solo lo necesita el dueño.
//
// El texto va en Helvetica, la fuente que jsPDF ya trae: cubre los acentos y la eñe
// (COTIZACIÓN, Bendición, año) sin incrustar ninguna fuente, que son cientos de kilobytes mas.

import { telefonoVisible } from './texto';
import { normalizarColor, conLuz, tintaSobre, COLOR_POR_DEFECTO } from './color';

// --- Color ---
//
// La barra de la tabla y la raya del total van en el color de la tienda, no en un azul fijo.
// Se usa el MISMO tono oscuro que la barra superior del sitio (`conLuz(color, 0.20)`), asi que
// la cotizacion y la tienda se reconocen como la misma casa, y una copia vendida a otro cliente
// sale con su color sin tocar un archivo.
//
// Oscuro y no el acento puro: un documento de negocio con una barra en fucsia o verde lima deja
// de leerse como un documento. Bajarle la luz convierte cualquier color de marca en algo que
// aguanta llevar texto encima y parecer formal.
const COLOR_DE_BARRA = 0.2;

const aRgb = (hex) => {
  const n = normalizarColor(hex) || COLOR_POR_DEFECTO;
  return [parseInt(n.slice(1, 3), 16), parseInt(n.slice(3, 5), 16), parseInt(n.slice(5, 7), 16)];
};

const TINTA = [31, 41, 55];
const GRIS = [120, 126, 138];
const LINEA = [226, 228, 233];

const ANCHO = 595.28;
const ALTO = 841.89;
const M = 44;
const DER = ANCHO - M;
const UTIL = DER - M;

// Las seis columnas del modelo. CONCEPTO se lleva casi la mitad porque es la unica cuyo
// contenido no se sabe de antemano: un concepto como "Licencias Enterprise (Operadores)
// MaintainX (1 año)" tiene que caber en un renglon. Las cinco de numeros se quedan con lo justo
// —"4,900.00" ocupa 42 puntos— en vez de repartir el ancho a partes iguales.
const ANCHOS = { concepto: 236, cantidad: 47, precio: 56, total: 56, itbis: 56 };
const X = (() => {
  const c = [M];
  for (const k of ['concepto', 'cantidad', 'precio', 'total', 'itbis']) c.push(c[c.length - 1] + ANCHOS[k]);
  c.push(DER);
  return c;
})();

const ALTO_CABECERA = 24;
// Las cifras se escriben a 8.5 y con 6 puntos de aire a cada lado: con eso "1,234,567.89" entra
// en su columna sin rozar la de al lado. Medido, no estimado.
const TAM_CIFRA = 8.5;
const PAD_CIFRA = 6;
const ALTO_FILA = 30;
const RESERVA_PIE = 150;
const PAD = 8;

// La fecha como se escribe aqui: 20/11/2026. La usan los dos documentos.
export const fechaLarga = (iso) => {
  const [a, m, d] = String(iso || '').split('-');
  return a && m && d ? `${d}/${m}/${a}` : '';
};

// Siempre con dos decimales y sin simbolo, como el modelo: la moneda se dice una sola vez, en
// la linea del total. Repetir "RD$" en treinta celdas no informa de nada y ensucia la columna.
const cifra = (valor) => Number(valor || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Una cifra pegada al borde derecho de su columna, encogida si hiciera falta.
//
// El tamaño esta medido para que un millon largo quepa, pero nada impide cotizar algo que lo
// pase. Antes que dejar que dos columnas se monten —que es lo que convierte un documento en
// algo que no se puede mandar—, esa cifra sale un punto mas pequeña.
function cifraEnColumna(doc, valor, xDerecha, ancho, y) {
  const texto = typeof valor === 'string' ? valor : cifra(valor);
  for (let tam = TAM_CIFRA; tam >= 6.5; tam -= 0.5) {
    doc.setFontSize(tam);
    if (doc.getTextWidth(texto) <= ancho - PAD_CIFRA * 2) break;
  }
  doc.text(texto, xDerecha - PAD_CIFRA, y, { align: 'right' });
  doc.setFontSize(TAM_CIFRA);
}

function encajar(doc, texto, maxAncho, tamMax, tamMin) {
  for (let tam = tamMax; tam > tamMin; tam -= 0.5) {
    doc.setFontSize(tam);
    if (doc.getTextWidth(texto) <= maxAncho) return tam;
  }
  doc.setFontSize(tamMin);
  return tamMin;
}

// El logo de los ajustes, convertido a algo que jsPDF sepa pegar.
//
// Se pasa por un lienzo en vez de mandarle el archivo tal cual porque asi da igual que la tienda
// haya subido un JPEG, un PNG o un WEBP. El lienzo se alimenta de un blob: propio, no de la URL
// del almacen: una imagen de otro dominio ensucia el lienzo y toDataURL deja de funcionar.
//
// Devuelve null ante cualquier problema. Un logo que no carga no puede impedir que salga la
// cotizacion: se imprime solo el nombre de la tienda.
async function cargarLogo(url) {
  if (!url) return null;
  let objectUrl = '';
  try {
    const respuesta = await fetch(url, { mode: 'cors' });
    if (!respuesta.ok) return null;
    const blob = await respuesta.blob();
    if (!String(blob.type).startsWith('image/')) return null;
    objectUrl = URL.createObjectURL(blob);
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('LOGO'));
      el.src = objectUrl;
    });
    const lado = Math.max(img.naturalWidth, img.naturalHeight) || 1;
    const escala = Math.min(1, 200 / lado);
    const lienzo = document.createElement('canvas');
    lienzo.width = Math.max(1, Math.round(img.naturalWidth * escala));
    lienzo.height = Math.max(1, Math.round(img.naturalHeight * escala));
    lienzo.getContext('2d').drawImage(img, 0, 0, lienzo.width, lienzo.height);
    return { datos: lienzo.toDataURL('image/png'), ancho: lienzo.width, alto: lienzo.height };
  } catch {
    return null;
  } finally {
    if (objectUrl) URL.revokeObjectURL(objectUrl);
  }
}

// --- Cabecera: quien cotiza (izquierda) ---
function membrete(doc, papel, logo) {
  let y = 72;
  let xNombre = M;
  if (logo) {
    // Sin baldosa: aqui el fondo es blanco, asi que un JPEG con fondo blanco se funde solo y un
    // PNG transparente tambien. La baldosa era necesaria cuando el logo iba sobre azul marino.
    const alto = 42;
    const ancho = Math.min(120, (logo.ancho / logo.alto) * alto);
    doc.addImage(logo.datos, 'PNG', M, 38, ancho, alto);
    xNombre = M + ancho + 12;
  }
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(...TINTA);
  encajar(doc, papel.tienda, 250 - (xNombre - M), 19, 10);
  doc.text(papel.tienda, xNombre, y);

  y = 104;
  const tel = telefonoVisible(papel.telefono);
  // La razon social va en negrita y la primera: es la que firma. Si no se ha puesto no se
  // inventa, y el bloque empieza directamente por la direccion.
  if (papel.razonSocial) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text(papel.razonSocial, M, y);
    y += 14;
  }
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  const lineas = [papel.direccion, papel.rnc ? `RNC: ${papel.rnc}` : '', tel ? `TEL: ${tel}` : '', papel.correo ? `EMAIL: ${papel.correo}` : ''].filter(Boolean);
  for (const dato of lineas) {
    for (const parte of doc.splitTextToSize(dato, 260)) {
      doc.text(parte, M, y);
      y += 13;
    }
  }
  return y;
}

// --- Cabecera: de que papel se trata (derecha) ---
//
// El titulo y las filas los pone quien llama: "COTIZACIÓN" con fecha de expiracion, o "FACTURA
// DE VENTA" con su numero y su estado de pago. Una fila con el valor vacio no se dibuja: un
// guion no dice nada y le quita sitio a las que si.
function cabeceraDerecha(doc, titulo, filasCrudas) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(20);
  doc.setTextColor(...TINTA);
  doc.text(titulo, DER, 62, { align: 'right' });

  const filas = (filasCrudas || []).filter(([, valor]) => String(valor || '').trim());

  let y = 92;
  const xEtiqueta = DER - 118;
  for (const [etiqueta, valor] of filas) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(...GRIS);
    doc.text(etiqueta, xEtiqueta, y, { align: 'right' });
    doc.setFontSize(9.5);
    doc.setTextColor(...TINTA);
    // El valor se parte si no cabe —"100% contra entrega" ocupa dos renglones en el modelo— en
    // vez de montarse encima de su propia etiqueta.
    const partes = doc.splitTextToSize(valor || '—', 112);
    partes.forEach((parte, i) => doc.text(parte, DER, y + i * 12, { align: 'right' }));
    y += 14 + (partes.length - 1) * 12;
  }
  return y;
}

function bloqueDeCliente(doc, cliente, y) {
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.setTextColor(...GRIS);
  doc.setCharSpace(0.7);
  doc.text('CLIENTE', M, y);
  doc.setCharSpace(0);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11.5);
  doc.setTextColor(...TINTA);
  doc.text(cliente.nombre || '—', M, y + 16);

  let siguiente = y + 16;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(...GRIS);
  // El RNC va de primero, pegado al nombre, porque identifica al cliente: es el dato que su
  // contabilidad busca en el papel. La dirección y el teléfono son para contactarlo, y van
  // después. Solo la factura trae RNC; en la cotización el campo llega vacío y no ocupa línea.
  const identidad = cliente.rnc ? `RNC ${cliente.rnc}` : '';
  for (const dato of [identidad, cliente.direccion, telefonoVisible(cliente.telefono) || cliente.telefono].filter(Boolean)) {
    siguiente += 13;
    doc.text(dato, M, siguiente);
  }
  return siguiente;
}

// --- La tabla ---
function cabeceraDeTabla(doc, y, barra, tintaBarra) {
  doc.setFillColor(...barra);
  doc.rect(M, y, UTIL, ALTO_CABECERA, 'F');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.5);
  doc.setTextColor(...tintaBarra);
  doc.setCharSpace(0.5);
  const titulos = ['CONCEPTO', 'CANTIDAD', 'PRECIO', 'TOTAL', 'ITBIS', 'VALOR'];
  // Centrados sobre su columna, como en el modelo.
  titulos.forEach((t, i) => doc.text(t, (X[i] + X[i + 1]) / 2, y + 15.5, { align: 'center' }));
  doc.setCharSpace(0);
  return y + ALTO_CABECERA;
}

// La linea pequeña gris de debajo del concepto. Antes era solo `detalle`, con la garantia metida
// dentro como texto ("Garantia: 6 meses"); ahora la garantia y la serie son campos propios y se
// arman aqui. El papel sale igual que siempre: lo que cambio es que ahora se les pueden restar
// fechas, no lo que se imprime.
export function lineaPequena(linea) {
  const l = linea || {};
  return [l.detalle, l.garantia ? `Garantía: ${l.garantia}` : '', l.serie ? `Serie: ${l.serie}` : ''].filter(Boolean).join(' · ');
}

function filas(doc, cuentas, y, barra, tintaBarra) {
  let actual = y;
  for (const linea of cuentas.lineas) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    const partes = doc.splitTextToSize(linea.descripcion, ANCHOS.concepto - PAD * 2);
    const pequena = lineaPequena(linea);
    const altura = Math.max(ALTO_FILA, partes.length * 11.5 + (pequena ? 11 : 0) + 14);
    if (actual + altura > ALTO - RESERVA_PIE) {
      doc.addPage();
      actual = cabeceraDeTabla(doc, M + 16, barra, tintaBarra);
      // Volver a fijar la fuente del concepto: cabeceraDeTabla la deja en negrita y a 7.5, y
      // sin esto el PRIMER renglon de cada pagina nueva salia en negrita y mas pequeño que los
      // demas. Se nota solo cuando una cotizacion pasa de una hoja, que es justo cuando nadie
      // lo mira.
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
    }
    const base = actual + 17;
    doc.setTextColor(...TINTA);
    partes.forEach((parte, i) => doc.text(parte, X[0] + PAD, base + i * 11.5));
    if (pequena) {
      // La linea pequeña gris: "Garantía: 1 año · Serie: SN-0012". Es la condicion que convierte
      // un precio suelto en algo que el cliente entiende, y en una factura es la prueba de hasta
      // cuando se responde por ese aparato.
      doc.setFontSize(7.5);
      doc.setTextColor(...GRIS);
      doc.text(doc.splitTextToSize(pequena, ANCHOS.concepto - PAD * 2)[0], X[0] + PAD, base + partes.length * 11.5 - 0.5);
    }
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(TAM_CIFRA);
    doc.setTextColor(...TINTA);
    doc.text(String(linea.cantidad), (X[1] + X[2]) / 2, base, { align: 'center' });
    // La base, no el precio que se tecleo: con ITBIS incluido el precio de catalogo es el
    // final, y lo que tiene que cuadrar en el papel es PRECIO × CANTIDAD = TOTAL.
    cifraEnColumna(doc, linea.precioBase, X[3], ANCHOS.precio, base);
    cifraEnColumna(doc, linea.total, X[4], ANCHOS.total, base);
    // Guion y no "0.00" cuando la linea va exenta: un cero parece un impuesto que se calculo y
    // dio cero; el guion dice que ahi no aplica.
    cifraEnColumna(doc, linea.gravada ? cifra(linea.impuesto) : '–', X[5], ANCHOS.itbis, base);
    cifraEnColumna(doc, linea.valor, X[6], DER - X[5], base);

    // Solo una raya fina por debajo. El modelo no lleva rejilla: las columnas se leen por la
    // alineacion, y las lineas verticales solo meterian ruido.
    doc.setDrawColor(...LINEA);
    doc.setLineWidth(0.5);
    doc.line(M, actual + altura, DER, actual + altura);
    actual += altura;
  }
  return actual;
}

// Las filas de totales, a la derecha. Quien llama decide cuales: una cotizacion lleva subtotal
// e ITBIS; una factura puede llevar ademas descuento y envio. La ultima fila —el total— va
// siempre en grande y debajo de la raya del color de la tienda.
function totales(doc, { filas, totalEtiqueta, totalValor, despues, pie }, y, barra) {
  const xEtiqueta = DER - 110;
  let actual = y + 26;

  for (const [etiqueta, valor] of filas) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(...GRIS);
    doc.setCharSpace(0.4);
    doc.text(etiqueta, xEtiqueta, actual, { align: 'right' });
    doc.setCharSpace(0);
    doc.setFontSize(10);
    doc.setTextColor(...TINTA);
    doc.text(cifra(valor), DER, actual, { align: 'right' });
    actual += 20;
  }

  actual -= 8;
  doc.setDrawColor(...barra);
  doc.setLineWidth(1.2);
  doc.line(DER - 230, actual, DER, actual);

  actual += 20;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(...TINTA);
  doc.setCharSpace(0.3);
  doc.text(totalEtiqueta, xEtiqueta, actual, { align: 'right' });
  doc.setCharSpace(0);
  doc.setFontSize(13);
  doc.text(cifra(totalValor), DER, actual, { align: 'right' });

  // Lo cobrado a cuenta y lo que queda van DEBAJO del total, no entre las filas de arriba: un
  // abono no cambia lo que costó la venta, cambia lo que falta por cobrar. Puesto arriba haría
  // pensar que el total ya viene descontado, y entonces el papel se contradice con la orden.
  // La ultima fila —el balance— en negrita: es la cifra que se mira.
  for (const [etiqueta, valor, destacada] of (despues || []).filter(Boolean)) {
    actual += 18;
    doc.setFont('helvetica', destacada ? 'bold' : 'normal');
    doc.setFontSize(destacada ? 9.5 : 8.5);
    doc.setTextColor(...(destacada ? TINTA : GRIS));
    doc.setCharSpace(0.4);
    doc.text(etiqueta, xEtiqueta, actual, { align: 'right' });
    doc.setCharSpace(0);
    doc.setFontSize(destacada ? 11.5 : 10);
    doc.setTextColor(...TINTA);
    doc.text(cifra(valor), DER, actual, { align: 'right' });
  }

  // La linea pequeña de debajo: "Precios con ITBIS incluido", "Sin valor fiscal". Sin ella el
  // cliente ve una base que no cuadra con el precio publicado y piensa que hay un error.
  for (const texto of (pie || []).filter(Boolean)) {
    actual += 16;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...GRIS);
    doc.text(texto, DER, actual, { align: 'right' });
  }
  return actual;
}

function nota(doc, texto, y) {
  if (!texto) return y;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(...GRIS);
  let actual = y + 30;
  for (const linea of doc.splitTextToSize(texto, UTIL - 180)) {
    if (actual > ALTO - 50) break;
    doc.text(linea, M, actual);
    actual += 10.5;
  }
  return actual;
}

// Numero de pagina, solo cuando hay mas de una. En una cotizacion de una hoja seria ruido; en
// una de tres, saber que no falta ninguna es parte del documento.
function paginas(doc) {
  const cuantas = doc.getNumberOfPages();
  if (cuantas < 2) return;
  for (let i = 1; i <= cuantas; i += 1) {
    doc.setPage(i);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...GRIS);
    doc.text(`Página ${i} de ${cuantas}`, DER, ALTO - 28, { align: 'right' });
  }
}

// Nombre del archivo que se descarga. Lleva el documento, su numero, el cliente y la tienda:
// en la carpeta de descargas de alguien que maneja cincuenta papeles, eso es la diferencia
// entre encontrarlo y no.
export function nombreDeArchivo(prefijo, numero, cliente, tienda) {
  const limpio = (v) => String(v || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
  const c = limpio(cliente);
  const t = limpio(tienda);
  return `${prefijo}-${numero}${c ? `-${c}` : ''}${t ? `-${t}` : ''}.pdf`;
}

// El PDF como blob, a partir de una descripcion del documento. No sabe si es una cotizacion o
// una factura: solo dibuja lo que se le describe.
export async function pdfDeDocumento(desc, papel) {
  // El tono oscuro del color de la tienda, y encima la tinta que mas contraste da sobre el.
  // Se mide, no se da por hecho que sea blanca: un dueño puede poner un amarillo cuya version
  // oscura siga siendo bastante clara, y ahi el texto tiene que ser negro.
  const hexBarra = conLuz(normalizarColor(papel.color) || COLOR_POR_DEFECTO, COLOR_DE_BARRA) || COLOR_POR_DEFECTO;
  const barra = aRgb(hexBarra);
  const tintaBarra = aRgb(tintaSobre(hexBarra));

  const [{ jsPDF }, logo] = await Promise.all([import('jspdf'), cargarLogo(papel.logo)]);
  const doc = new jsPDF({ unit: 'pt', format: 'a4', compress: true });

  const finIzquierda = membrete(doc, papel, logo);
  const finDerecha = cabeceraDerecha(doc, desc.titulo, desc.campos);
  const finCliente = bloqueDeCliente(doc, desc.cliente, Math.max(finIzquierda, finDerecha) + 20);
  const yTabla = cabeceraDeTabla(doc, finCliente + 24, barra, tintaBarra);
  const finTabla = filas(doc, desc.cuentas, yTabla, barra, tintaBarra);
  nota(doc, desc.nota, totales(doc, desc.totales, finTabla, barra));
  paginas(doc);

  doc.setProperties({ title: desc.titulo_pdf || desc.titulo, subject: desc.asunto || '', creator: papel.tienda });
  return { blob: doc.output('blob'), nombre: nombreDeArchivo(desc.prefijoArchivo, desc.numero, desc.cliente.nombre, papel.tienda) };
}

// Descargar el archivo, sin preguntar nada.
//
// Antes se intentaba primero la hoja de compartir del sistema, pensando en mandarlo por
// WhatsApp de un toque desde el telefono. En Windows esa hoja es una ventana enorme con Teams,
// Outlook, OneDrive y una lista de contactos: cuatro clics y un susto para algo que se pedia en
// uno. Se quito. Quien quiera compartirlo lo comparte desde el archivo ya descargado, que es lo
// que hace todo el mundo.
export function descargarArchivo(blob, nombre) {
  const url = URL.createObjectURL(blob);
  const enlace = document.createElement('a');
  enlace.href = url;
  enlace.download = nombre;
  document.body.appendChild(enlace);
  enlace.click();
  enlace.remove();
  // Se revoca con holgura: revocar en el mismo tiro deja a algunos navegadores sin nada que
  // descargar.
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}

// Pintar el PDF en una pestaña que YA esta abierta.
//
// La pestaña tiene que abrirla el que llama, dentro del propio clic. Si se abriera aqui —despues
// del await que genera el PDF— el navegador ya no la ve como consecuencia de un clic y la
// bloquea como ventana emergente. Por eso esta funcion recibe la pestaña vacia y solo la llena.
//
// Recibe una funcion que genera el PDF, no un documento: asi vale igual para una cotizacion
// y para una factura.
//
// Devuelve el nombre del archivo por si hay que caer en la descarga.
export async function abrirEnPestana(pestana, generar) {
  const { blob, nombre } = await generar();
  const url = URL.createObjectURL(blob);
  if (!pestana || pestana.closed) {
    // La pestaña no se pudo abrir (bloqueador de emergentes). Antes que dejar al dueño sin su
    // cotizacion, se descarga.
    descargarArchivo(blob, nombre);
    return { nombre, abierta: false };
  }
  pestana.location = url;
  // Se corta el enlace de vuelta: la pestaña nueva no tiene por que poder tocar el panel.
  try { pestana.opener = null; } catch { /* algunos navegadores no dejan; no importa */ }
  // Se suelta a los cinco minutos. Mientras tanto la pestaña funciona —recargar despues de eso
  // la deja en blanco, y entonces se vuelve a pulsar Ver—, y asi no se acumula un PDF en
  // memoria por cada vez que se mira uno.
  setTimeout(() => URL.revokeObjectURL(url), 300000);
  return { nombre, abierta: true };
}
