// Marca, modelo y codigo de barras de un producto: lo que Google llama "identificadores" y
// exige para que una ficha pueda salir como resultado de compras.
//
// POR QUE ESTO ES UN MODULO Y NO CUATRO LINEAS EN EL SCHEMA. Aqui lo delicado no es el formato
// sino QUE NO SE INVENTE NADA. Un GTIN mal puesto no es un campo vacio: es un campo que apunta
// al producto de otro. Google lo cruza con su catalogo mundial, y si el codigo pertenece a otra
// cosa la ficha sale con el nombre, la foto y hasta el precio de referencia equivocados. Mas
// vale no declararlo. Por eso el GTIN se valida con su digito de control antes de publicarlo:
// un numero tecleado a mano con una cifra cambiada no llega nunca al HTML.
//
// Y por eso tampoco se rellena la marca con el nombre de la tienda, que es la tentacion obvia
// cuando el campo esta vacio en 50 productos: "Synaptic Tech" no fabrica los monitores Dahua.
// La marca es la del fabricante o no es nada.
//
// Copia de src/lib/identificadores.js. Una prueba compara las dos sobre los mismos productos.

const texto = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

const MAX_MARCA = 60;
const MAX_MODELO = 60;

// Longitudes que existen: EAN-8, UPC-A, EAN-13 y el de caja GTIN-14. Cualquier otra cosa es un
// numero que alguien escribio pensando que era un codigo de barras.
const LARGOS_GTIN = [8, 12, 13, 14];

// El digito de control de un GTIN: se pesan las cifras alternando 3 y 1 desde la derecha, y lo
// que falte para la decena siguiente es el ultimo digito. Es la misma cuenta para los cuatro
// largos. Detecta cualquier cifra cambiada y casi todas las parejas intercambiadas.
function esGtinValido(valor) {
  const v = String(valor == null ? '' : valor).trim();
  if (!/^\d+$/.test(v) || !LARGOS_GTIN.includes(v.length)) return false;
  const digitos = v.split('').map(Number);
  const control = digitos.pop();
  let suma = 0;
  for (let i = digitos.length - 1, peso = 3; i >= 0; i -= 1, peso = peso === 3 ? 1 : 3) suma += digitos[i] * peso;
  return (10 - (suma % 10)) % 10 === control;
}

// Lo que se guarda en el catalogo cuando el dueño rellena el formulario. El GTIN se guarda
// aunque este mal —no se le borra lo que escribio— y es al publicarlo cuando se descarta; el
// panel le avisa de que ese numero no va a salir.
function limpiarIdentificadores(datos) {
  const d = datos || {};
  return {
    marca: texto(d.marca, MAX_MARCA),
    modelo: texto(d.modelo, MAX_MODELO),
    gtin: String(d.gtin == null ? '' : d.gtin).replace(/[\s-]+/g, '').slice(0, 14),
  };
}

// El SKU sale del ID interno, que ya es unico y no cambia aunque al producto le cambien el
// nombre. No se le pide al dueño: es el unico identificador que esta tienda puede dar siempre.
const skuDe = (producto) => String((producto && producto.id) || '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

// El trozo de JSON-LD. Cada campo entra solo si tiene valor de verdad, porque un `brand` vacio
// en el schema vale menos que su ausencia: Google lo cuenta como declarado y mal.
function identificadoresSchema(producto) {
  const p = producto || {};
  const marca = texto(p.marca, MAX_MARCA);
  const modelo = texto(p.modelo, MAX_MODELO);
  const gtin = String(p.gtin == null ? '' : p.gtin).replace(/[\s-]+/g, '');
  const sku = skuDe(p);
  return {
    ...(marca ? { brand: { '@type': 'Brand', name: marca } } : {}),
    ...(modelo ? { mpn: modelo } : {}),
    ...(esGtinValido(gtin) ? { gtin } : {}),
    ...(sku ? { sku } : {}),
  };
}

module.exports = { esGtinValido, limpiarIdentificadores, identificadoresSchema, skuDe, LARGOS_GTIN, MAX_MARCA, MAX_MODELO };
