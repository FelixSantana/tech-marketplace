// Los datos del negocio en el lenguaje que Google entiende (schema.org/Store), para el lado
// del servidor.
//
// POR QUE SE MUDO AQUI. Esto se inyectaba desde el navegador, y el comentario que lo explicaba
// decia: "la portada es un archivo estatico y estos datos viven en la base de datos, que solo se
// lee al ejecutar; en Vercel el sistema de archivos gana a las reescrituras, asi que `/` no
// puede pasar por una funcion sin renombrar el HTML del build".
//
// Eso dejo de ser cierto: el HTML se renombro a tienda.html justo para eso, y hoy `/` la sirve
// api/portada. Mientras el bloque siguiera saliendo del navegador, Google solo lo veia en su
// segunda pasada —la que ejecuta JavaScript y llega dias despues, si llega—. Es decir: el dato
// que hace que una tienda salga en "tienda de computadoras cerca de mi" era el ultimo en
// llegar. Ahora viaja en el HTML inicial, igual que la lista de productos.
//
// Copia de src/lib/negocioSchema.js, por lo mismo que rutas.cjs y tienda.cjs: `src/` son modulos
// ES y `api/_lib/` es CommonJS. Una prueba compara las dos copias sobre los mismos ajustes.
//
// LO QUE ESTA VACIO NO SE PUBLICA. Un RNC o una direccion inventados no son relleno: son
// afirmaciones falsas sobre la identidad de un negocio, y ademas Google penaliza los datos
// estructurados que no se corresponden con lo que se ve en la pagina.
const { nombreDeTienda } = require('./tienda.cjs');
const { paisIso } = require('./politicas.cjs');
const { horarioSchema } = require('./horario.cjs');

const COBERTURA_POR_DEFECTO = 'Entrega en todo el país';
const PAGOS_POR_DEFECTO = ['Efectivo', 'Transferencia', 'Depósito bancario'];

const texto = (v, max) => String(v == null ? '' : v).trim().slice(0, max);

// Copia reducida de datosDeNegocio: aqui solo hacen falta los campos que viajan al schema,
// no los sellos ni el resto de la vitrina.
function datosDeNegocio(settings) {
  const n = (settings && settings.negocio) || {};
  const pagos = Array.isArray(n.pagos) ? n.pagos.map((p) => texto(p, 40)).filter(Boolean) : null;
  return {
    rnc: texto(n.rnc, 30),
    direccion: texto(n.direccion, 160),
    horario: texto(n.horario, 80),
    cobertura: n.cobertura === undefined ? COBERTURA_POR_DEFECTO : texto(n.cobertura, 80),
    correo: texto(n.correo, 120),
    ciudad: texto(n.ciudad, 80),
    codigoPostal: texto(n.codigoPostal, 20),
    pais: texto(n.pais, 2).toUpperCase(),
    pagos: pagos || (n.pagos === undefined ? PAGOS_POR_DEFECTO.slice() : []),
  };
}

// Un RNC de ceros NO es un RNC: es el marcador que deja un campo sin llenar.
//
// La tienda de verdad lleva "000000000000" guardado desde que se instaló. Mientras el bloque se
// escribía desde el navegador apenas se notaba; en el HTML servido pasa a ser lo primero que
// Google lee, y es una afirmación falsa sobre la identidad fiscal de un negocio: exactamente lo
// que el resto de este archivo se cuida de no hacer. Mejor callarlo hasta que haya uno.
//
// (En la factura sí se sigue imprimiendo lo que haya: ahí el papel es del dueño y es él quien
// decide qué pone. Aquí se le está declarando a un tercero.)
const esRncDeVerdad = (rnc) => /[1-9]/.test(String(rnc || '').replace(/\D/g, ''));

// Entre cuanto y cuanto se compra aqui. Google lo pide de una empresa local y acepta tanto los
// signos de dolar como una horquilla de verdad; esta es de verdad, porque sale de los precios
// publicados. No se inventa ni se redondea a "$$": si el catalogo va de 150 a 95,000, eso es.
//
// Lo que no tiene precio puesto no cuenta: un producto "a consultar" vale 0 en los datos, y
// meterlo haria que la tienda dijera que empieza en cero.
function rangoDePrecios(productos, moneda) {
  const precios = [];
  for (const p of (Array.isArray(productos) ? productos : [])) {
    const lista = (p.variants || []).length
      ? p.variants.map((v) => Number(v.price) || 0)
      : [Number(p.price) || 0];
    for (const v of lista) if (v > 0) precios.push(v);
  }
  if (!precios.length) return '';
  const min = Math.min(...precios);
  const max = Math.max(...precios);
  const escribir = (v) => `${moneda}${v.toLocaleString('es-DO')}`;
  return min === max ? escribir(min) : `${escribir(min)} - ${escribir(max)}`;
}

function negocioSchema(settings, origen, productos) {
  const s = settings || {};
  const n = datosDeNegocio(s);
  const rango = rangoDePrecios(productos, String(s.currency || '').trim() ? `${String(s.currency).trim()} ` : '');
  const telefono = String(s.whatsapp || '').replace(/\D/g, '');
  const pais = paisIso(s);
  const horario = horarioSchema(n.horario);

  return {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: nombreDeTienda(s),
    ...(s.tagline ? { description: s.tagline } : {}),
    ...(origen ? { url: origen } : {}),
    ...(s.logo && /^https?:\/\//.test(s.logo) ? { image: s.logo, logo: s.logo } : {}),
    ...(telefono ? { telephone: `+${telefono}` } : {}),
    ...(n.correo ? { email: n.correo } : {}),
    // El horario se declaraba tal cual lo escribio el dueño: "Lun a Sáb - 09:00 am a 06:00 pm"
    // dentro de openingHours, que espera "Mo-Sa 09:00-18:00". Era un campo estructurado lleno
    // de texto que ningun buscador lee. Ahora se interpreta (ver horario.cjs) y, si no se
    // entiende sin suponer, no se declara nada: el horario se sigue viendo tal cual en el pie
    // de la tienda, que es donde lo lee una persona.
    ...(horario ? { openingHoursSpecification: horario } : {}),
    ...(n.pagos && n.pagos.length ? { paymentAccepted: n.pagos.join(', ') } : {}),
    // El país salía escrito a mano como 'DO': correcto en esta tienda y en ninguna otra, igual
    // que pasaba con 'DOP' en la ficha de producto. Ahora sale de Ajustes, y si el dueño no lo
    // ha puesto no se declara: una dirección sin país es incompleta, pero una dirección en el
    // país equivocado es falsa.
    ...(n.direccion || n.ciudad || n.codigoPostal || pais
      ? {
        address: {
          '@type': 'PostalAddress',
          ...(n.direccion ? { streetAddress: n.direccion } : {}),
          // Google pide la ciudad y el codigo postal de una empresa local. Los pone el dueño
          // en Ajustes: no se deducen de la calle ni del pais.
          ...(n.ciudad ? { addressLocality: n.ciudad } : {}),
          ...(n.codigoPostal ? { postalCode: n.codigoPostal } : {}),
          ...(pais ? { addressCountry: pais } : {}),
        },
      }
      : {}),
    ...(n.cobertura ? { areaServed: n.cobertura } : {}),
    ...(rango ? { priceRange: rango } : {}),
    // El RNC es el identificador fiscal del negocio. taxID es el campo que le corresponde.
    ...(esRncDeVerdad(n.rnc) ? { taxID: n.rnc } : {}),
  };
}

function valeLaPenaPublicar(settings) {
  const s = settings || {};
  const n = datosDeNegocio(s);
  return !!(String(s.storeName || '').trim() && (s.whatsapp || n.direccion || n.horario || n.correo));
}

module.exports = { negocioSchema, valeLaPenaPublicar, rangoDePrecios };
