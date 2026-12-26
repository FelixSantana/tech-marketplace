import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { inyectarMetaProducto, descripcionDe, imagenDe, precioDesde, stockTotal, escapar } = require('./producto-html.cjs');

const BASE = 'https://synaptic-tech-catalogo.vercel.app';
const settings = { storeName: 'Synaptic Tech', currency: 'RD$' };
const html = `<!doctype html>
<html lang="es">
  <head>
    <meta charset="UTF-8" />
    <title>Synaptic Tech — Catálogo</title>
    <meta name="description" content="portada" />
    <link rel="canonical" href="${BASE}/" />
    <meta property="og:title" content="portada" />
    <meta name="twitter:card" content="summary_large_image" />
  </head>
  <body><div id="root"></div></body>
</html>`;

const laptop = { id: 'p_1_era4q', name: 'Dell Latitude 3190', description: 'Procesador Pentium, 8GB RAM', warranty: '3 meses', category: 'Laptops', price: 7500, stockQty: 5, images: [`${BASE}/blob/foto.jpg`], primaryImage: 0 };
const conFotoIncrustada = { ...laptop, images: ['data:image/jpeg;base64,AAAA'] };
const servicio = { id: 'p_5_svc01', name: 'Mantenimiento de laptop', description: 'Limpieza interna y cambio de pasta térmica', category: 'Servicios', price: 1500, stockQty: 1, images: [], esServicio: true, estado: { nivel: 'nuevo' }, gtin: '4006381333931' };
const agotado = { ...laptop, stockQty: 0 };
const conVariantes = { id: 'p_2_abc12', name: 'Laptop Ryzen', price: 18000, images: [], variantAxis: 'Capacidad', variants: [{ id: 'v1', label: '256GB', price: 18000, stockQty: 0 }, { id: 'v2', label: '512GB', price: 22000, stockQty: 2 }] };

// El primer <script> de datos estructurados es el del producto; el segundo, la miga de pan.
const schemaDe = (salida) => JSON.parse(salida.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g, '<'));

const meta = (salida, clave) => {
  const m = salida.match(new RegExp(`(?:property|name)="${clave}" content="([^"]*)"`));
  return m ? m[1] : null;
};

// Lo que Search Console dejaba en "Descubierta: actualmente sin indexar": 50 fichas a las que
// no apuntaba nada dentro del propio sitio salvo la portada.
describe('los otros productos de la categoria, en el HTML servido', () => {
  const otraLaptop = { id: 'p_9_zzz11', name: 'HP ProBook 440', category: 'Laptops', price: 21000, images: [] };
  const unMonitor = { id: 'p_8_yyy22', name: 'Monitor Dahua LM22', category: 'Monitores', price: 6500, images: [] };
  const conLista = inyectarMetaProducto(html, { producto: laptop, settings, base: BASE, ruta: '/p/x', productos: [laptop, otraLaptop, unMonitor] });

  it('enlaza a los otros de su categoria con enlaces de verdad', () => {
    expect(conLista).toContain('href="/p/hp-probook-440-zzz11"');
    expect(conLista).toContain('HP ProBook 440');
  });

  it('no enlaza a los de otra categoria ni a si mismo', () => {
    expect(conLista).not.toContain('Monitor Dahua LM22');
    expect(conLista).not.toContain('href="/p/dell-latitude-3190-era4q"');
  });

  it('lleva el precio al lado, que es lo que decide si merece la pena el clic', () => {
    expect(conLista).toContain('RD$ 21,000');
  });

  it('el titulo del bloque nombra la categoria', () => {
    expect(conLista).toContain('Más en Laptops');
  });

  it('sin otros en su categoria no pinta el bloque, en vez de uno vacio', () => {
    const solo = inyectarMetaProducto(html, { producto: laptop, settings, base: BASE, ruta: '/p/x', productos: [laptop, unMonitor] });
    expect(solo).not.toContain('relacionados-lista');
  });

  it('sin catalogo no se cae: la ficha se sirve igual', () => {
    const sin = inyectarMetaProducto(html, { producto: laptop, settings, base: BASE, ruta: '/p/x' });
    expect(sin).toContain('Dell Latitude 3190');
    expect(sin).not.toContain('relacionados-lista');
  });

  it('escapa el nombre de un producto con comillas', () => {
    const raro = { id: 'p_7_xxx33', name: 'Cable "premium" <b>', category: 'Laptops', price: 500, images: [] };
    const salida = inyectarMetaProducto(html, { producto: laptop, settings, base: BASE, ruta: '/p/x', productos: [laptop, raro] });
    expect(salida).toContain('&quot;premium&quot;');
    expect(salida).not.toContain('<b>');
  });
});

describe('precioDesde y stockTotal', () => {
  it('toma el precio del producto sin variantes', () => expect(precioDesde(laptop)).toBe(7500));
  it('toma el minimo de las variantes', () => expect(precioDesde(conVariantes)).toBe(18000));
  it('suma el stock de las variantes', () => expect(stockTotal(conVariantes)).toBe(2));
  it('cuenta el stock del producto sin variantes', () => expect(stockTotal(laptop)).toBe(5));
});

describe('imagenDe', () => {
  it('usa la foto del producto si es una URL', () => expect(imagenDe(laptop, BASE)).toBe(`${BASE}/blob/foto.jpg`));
  // El respaldo es /og.jpg, que sirve api/og: asi un producto sin foto se comparte con la marca de
  // SU tienda —la derivada del logo del dueño— y no con el archivo de Synaptic.
  it('cae a la imagen de la tienda si la foto esta incrustada en el catalogo', () => {
    expect(imagenDe(conFotoIncrustada, BASE)).toBe(`${BASE}/og.jpg`);
  });
  it('cae a la imagen de la tienda si el producto no tiene fotos', () => {
    expect(imagenDe(conVariantes, BASE)).toBe(`${BASE}/og.jpg`);
  });
});

describe('descripcionDe', () => {
  it('lleva precio, garantia y descripcion', () => {
    const d = descripcionDe(laptop, settings);
    expect(d).toContain('RD$ 7,500');
    expect(d).toContain('Garantía: 3 meses');
    expect(d).toContain('Pídelo por WhatsApp');
  });
  it('dice "desde" cuando hay variantes', () => expect(descripcionDe(conVariantes, settings)).toMatch(/^desde RD\$ 18,000/));
  it('no se pasa de 200 caracteres', () => {
    const largo = { ...laptop, description: 'x'.repeat(500) };
    expect(descripcionDe(largo, settings).length).toBeLessThanOrEqual(200);
  });
});

describe('escapar', () => {
  it('escapa comillas y signos de etiqueta', () => {
    expect(escapar('Dell "Pro" <b>&</b>')).toBe('Dell &quot;Pro&quot; &lt;b&gt;&amp;&lt;/b&gt;');
  });
});

describe('inyectarMetaProducto', () => {
  const salida = inyectarMetaProducto(html, { producto: laptop, settings, base: BASE, ruta: '/p/dell-latitude-3190-era4q' });
  const servicioHtml = inyectarMetaProducto(html, { producto: servicio, settings, base: BASE, ruta: '/p/mantenimiento-de-laptop-svc01' });

  it('pone el titulo del producto y quita el de la portada', () => {
    // Con la categoria detras: "Dell Latitude 3190" no contiene ninguna de las palabras que la
    // gente escribe de verdad en el buscador, y "Laptops" si. Las reglas estan en titulos.cjs.
    expect(salida).toContain('<title>Dell Latitude 3190 · Laptops — Synaptic Tech</title>');
    expect(salida).not.toContain('<title>Synaptic Tech — Catálogo</title>');
  });

  it('apunta og:url y canonical a la ruta del producto', () => {
    expect(meta(salida, 'og:url')).toBe(`${BASE}/p/dell-latitude-3190-era4q`);
    expect(salida).toContain(`<link rel="canonical" href="${BASE}/p/dell-latitude-3190-era4q" />`);
  });

  it('no deja las etiquetas de la portada duplicadas', () => {
    expect(salida.match(/property="og:title"/g)).toHaveLength(1);
    expect(salida.match(/name="description"/g)).toHaveLength(1);
    expect(salida.match(/rel="canonical"/g)).toHaveLength(1);
    expect(meta(salida, 'og:title')).not.toBe('portada');
  });

  it('usa la foto del producto como og:image', () => {
    expect(meta(salida, 'og:image')).toBe(`${BASE}/blob/foto.jpg`);
  });

  it('marca disponibilidad y precio para Facebook', () => {
    expect(meta(salida, 'product:price:amount')).toBe('7500');
    expect(meta(salida, 'product:availability')).toBe('in stock');
    expect(meta(inyectarMetaProducto(html, { producto: agotado, settings, base: BASE, ruta: '/p/x' }), 'product:availability')).toBe('out of stock');
  });

  it('incluye datos estructurados para Google', () => {
    const m = salida.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/);
    const datos = JSON.parse(m[1].replace(/\\u003c/g, '<'));
    expect(datos).toMatchObject({ '@type': 'Product', name: 'Dell Latitude 3190' });
    expect(datos.offers).toMatchObject({ price: 7500, priceCurrency: 'DOP', availability: 'https://schema.org/InStock' });
  });

  // Lo que Google reclamaba en "Fichas de comerciantes": un producto sin marca ni identificador
  // no puede salir en los resultados de compras.
  it('declara marca, modelo y codigo de barras cuando el dueño los puso', () => {
    const conMarca = { ...laptop, marca: 'Dell', modelo: 'LAT-3190', gtin: '4006381333931' };
    const datos = schemaDe(inyectarMetaProducto(html, { producto: conMarca, settings, base: BASE, ruta: '/p/x' }));
    expect(datos.brand).toEqual({ '@type': 'Brand', name: 'Dell' });
    expect(datos.mpn).toBe('LAT-3190');
    expect(datos.gtin).toBe('4006381333931');
  });

  it('el SKU sale siempre, aunque no haya marca ni codigo', () => {
    expect(schemaDe(salida).sku).toBe('p_1_era4q');
    expect(schemaDe(salida).brand).toBeUndefined();
  });

  // Un codigo de barras equivocado apunta al producto de OTRO en el catalogo mundial de Google.
  it('un codigo de barras con una cifra mal no se publica', () => {
    const malo = { ...laptop, gtin: '4006381333932' };
    expect(schemaDe(inyectarMetaProducto(html, { producto: malo, settings, base: BASE, ruta: '/p/x' })).gtin).toBeUndefined();
  });

  it('la condicion del equipo va tambien dentro de la oferta, que es de donde la lee Google', () => {
    const usada = { ...laptop, estado: { nivel: 'muy-bueno', nota: 'Buen estado' } };
    const datos = schemaDe(inyectarMetaProducto(html, { producto: usada, settings, base: BASE, ruta: '/p/x' }));
    expect(datos.itemCondition).toBe('https://schema.org/UsedCondition');
    expect(datos.offers.itemCondition).toBe('https://schema.org/UsedCondition');
  });

  it('sin condicion declarada no se inventa ninguna, ni fuera ni dentro de la oferta', () => {
    const datos = schemaDe(salida);
    expect(datos.itemCondition).toBeUndefined();
    expect(datos.offers.itemCondition).toBeUndefined();
  });

  // Un mantenimiento de laptop no tiene codigo de barras, ni esta "nuevo", ni hay tres en el
  // almacen: declararlo Product obliga a callar tres campos que Google luego reclama.
  it('un servicio se declara Service, no Product', () => {
    const datos = schemaDe(servicioHtml);
    expect(datos['@type']).toBe('Service');
    expect(datos.serviceType).toBe('Servicios');
    expect(datos.category).toBeUndefined();
  });

  it('un servicio dice quien lo presta, que es lo que un Product no lleva', () => {
    const p = schemaDe(servicioHtml).provider;
    expect(p['@type']).toBe('Store');
    expect(p.name).toBe('Synaptic Tech');
    expect(p.url).toBe(`${BASE}/`);
    // Va DENTRO de otro bloque que ya trae el contexto; repetirlo lo invalida.
    expect('@context' in p).toBe(false);
  });

  // Google lee el provider como una empresa local y pedia la direccion, el telefono y la
  // imagen. La tienda YA los tiene en Ajustes: se estaban callando porque este bloque se
  // escribia aparte en vez de reutilizar el que la portada publica de si misma.
  it('el proveedor lleva lo que la tienda tenga puesto, no solo el nombre', () => {
    const completos = {
      ...settings,
      whatsapp: '18095551234',
      logo: 'https://blob.example.com/logo.jpg',
      negocio: { direccion: 'Calle Villa Bendición #2', ciudad: 'Santo Domingo Este', codigoPostal: '11501', pais: 'DO', horario: 'Lun a Sáb 9:00 am a 6:00 pm', correo: 'a@b.do' },
    };
    const p = schemaDe(inyectarMetaProducto(html, { producto: servicio, settings: completos, base: BASE, ruta: '/p/x' })).provider;
    expect(p.telephone).toBe('+18095551234');
    expect(p.image).toBe('https://blob.example.com/logo.jpg');
    expect(p.address).toEqual({
      '@type': 'PostalAddress',
      streetAddress: 'Calle Villa Bendición #2',
      addressLocality: 'Santo Domingo Este',
      postalCode: '11501',
      addressCountry: 'DO',
    });
    expect(p.openingHoursSpecification.opens).toBe('09:00');
    expect(p.openingHoursSpecification.closes).toBe('18:00');
  });

  // Y lo que la tienda no tiene puesto sigue sin publicarse: la regla no cambia por reutilizar.
  it('el proveedor no se rellena con lo que no hay', () => {
    const p = schemaDe(servicioHtml).provider;
    expect('telephone' in p).toBe(false);
    expect('address' in p).toBe(false);
    expect('taxID' in p).toBe(false);
  });

  it('un servicio no declara existencias ni condicion: no significan nada', () => {
    const datos = schemaDe(servicioHtml);
    expect(datos.offers.availability).toBeUndefined();
    expect(datos.offers.itemCondition).toBeUndefined();
    expect(datos.itemCondition).toBeUndefined();
  });

  it('un servicio no declara codigo de barras ni SKU, que en Service no existen', () => {
    const datos = schemaDe(servicioHtml);
    expect(datos.sku).toBeUndefined();
    expect(datos.gtin).toBeUndefined();
    expect(datos.mpn).toBeUndefined();
  });

  it('pero si lleva su precio: un servicio tambien cuesta algo', () => {
    expect(schemaDe(servicioHtml).offers).toMatchObject({ '@type': 'Offer', price: 1500, priceCurrency: 'DOP' });
  });

  it('y lo que ve la persona no cambia: mismo nombre, misma descripcion', () => {
    expect(servicioHtml).toContain('Mantenimiento de laptop');
    expect(schemaDe(servicioHtml).name).toBe('Mantenimiento de laptop');
  });

  // og:type "product" es para cosas que se compran y se envian.
  it('para Facebook un servicio no es un producto', () => {
    expect(meta(servicioHtml, 'og:type')).toBe('website');
    expect(meta(servicioHtml, 'product:availability')).toBeNull();
    expect(meta(salida, 'og:type')).toBe('product');
  });

  it('un producto normal sigue siendo Product con todo lo suyo', () => {
    const datos = schemaDe(salida);
    expect(datos['@type']).toBe('Product');
    expect(datos.offers.availability).toBe('https://schema.org/InStock');
    expect(datos.sku).toBe('p_1_era4q');
  });

  // La moneda salia escrita a mano como 'DOP': correcto aqui y equivocado en cualquier copia
  // de esta tienda que cobre en otra cosa. Ahora sale del ajuste del dueño.
  it('la moneda sale de los ajustes, no está fija en el código', () => {
    const enDolares = inyectarMetaProducto(html, { producto: laptop, settings: { ...settings, currency: 'US$' }, base: BASE, ruta: '/p/x' });
    const datos = JSON.parse(enDolares.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g, '<'));
    expect(datos.offers.priceCurrency).toBe('USD');
    expect(meta(enDolares, 'product:price:currency')).toBe('USD');
  });

  // Antes que una moneda adivinada, ninguna oferta: "$" vale pesos o dolares segun el pais.
  it('calla el precio cuando la moneda no se puede saber', () => {
    const ambigua = inyectarMetaProducto(html, { producto: laptop, settings: { ...settings, currency: '$' }, base: BASE, ruta: '/p/x' });
    const datos = JSON.parse(ambigua.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)[1].replace(/\\u003c/g, '<'));
    expect(datos.offers).toBeUndefined();
    expect(meta(ambigua, 'product:price:amount')).toBeFalsy();
    // La pagina sigue siendo una pagina de producto completa.
    expect(datos.name).toBe('Dell Latitude 3190');
    expect(ambigua).toContain('<h1 class="detail-name">');
  });

  it('deja intacto el resto del HTML', () => {
    expect(salida).toContain('<meta charset="UTF-8" />');
  });

  it('escapa un nombre con comillas para no romper el atributo', () => {
    const conComillas = { ...laptop, name: 'Dell "Pro" 15"' };
    const s = inyectarMetaProducto(html, { producto: conComillas, settings, base: BASE, ruta: '/p/x' });
    expect(s).toContain('&quot;');
    expect(meta(s, 'og:title')).not.toContain('"');
  });
});

// ---------------------------------------------------------------------------
// El cuerpo de la ficha
// ---------------------------------------------------------------------------
//
// Durante un tiempo esto solo escribia etiquetas del <head>: la ficha llegaba con el #root
// vacio, 5 KB contra los 45 de la portada, sin su nombre, su precio ni un solo encabezado.

describe('el cuerpo de la ficha', () => {
  const salida = inyectarMetaProducto(html, { producto: laptop, settings, base: BASE, ruta: '/p/dell-latitude-3190-era4q' });

  it('va dentro de #root, para que React lo sustituya al montar', () => {
    expect(salida).toMatch(/<div id="root"><div class="overlay">/);
    expect(salida).not.toContain('<div id="root"></div>');
  });

  it('el nombre del producto es el h1 de la página', () => {
    expect(salida).toContain('<h1 class="detail-name">Dell Latitude 3190</h1>');
  });

  it('con la descripción, la garantía y el precio escritos', () => {
    expect(salida).toContain('Procesador Pentium, 8GB RAM');
    expect(salida).toContain('Garantía: 3 meses');
    expect(salida).toContain('RD$ 7,500');
  });

  it('enlaza su categoría y la portada: son la única salida sin JavaScript', () => {
    expect(salida).toContain('<a href="/c/laptops">Laptops</a>');
    expect(salida).toContain('<a href="/">Ver todo el catálogo de Synaptic Tech</a>');
  });

  it('usa las mismas clases que ProductDetail, para que el parpadeo se parezca a lo que queda', () => {
    expect(salida).toContain('class="panel detail-panel"');
    expect(salida).toContain('class="detail-body"');
    expect(salida).toContain('class="detail-price mono"');
  });

  it('lleva la miga de pan: Inicio › Laptops › el producto', () => {
    expect(salida).toContain('"@type":"BreadcrumbList"');
    expect(salida).toContain(`"name":"Laptops","item":"${BASE}/c/laptops"`);
    expect(salida).toContain('"position":3');
  });

  it('un producto sin categoría deja la miga en dos escalones', () => {
    const suelto = inyectarMetaProducto(html, { producto: { ...laptop, category: '' }, settings, base: BASE, ruta: '/p/x' });
    expect(suelto).toContain('"position":2,"name":"Dell Latitude 3190"');
    expect(suelto).not.toContain('class="detail-cat"');
  });

  // El respaldo /og.jpg es el logo de la tienda. En el hueco de la foto del producto confunde
  // mas de lo que ayuda: ahi no se pinta ninguna.
  it('no pinta el logo de la tienda donde va la foto del producto', () => {
    const sinFoto = inyectarMetaProducto(html, { producto: conFotoIncrustada, settings, base: BASE, ruta: '/p/x' });
    expect(sinFoto).toContain('<div class="placeholder">Sin imagen</div>');
    expect(sinFoto).not.toContain(`<img src="${BASE}/og.jpg"`);
    // En og:image si va, que es para lo que existe el respaldo.
    expect(meta(sinFoto, 'og:image')).toBe(`${BASE}/og.jpg`);
  });

  it('escapa el nombre tambien en el cuerpo', () => {
    const conComillas = inyectarMetaProducto(html, { producto: { ...laptop, name: 'Dell <b>Pro</b>' }, settings, base: BASE, ruta: '/p/x' });
    expect(conComillas).toContain('<h1 class="detail-name">Dell &lt;b&gt;Pro&lt;/b&gt;</h1>');
  });

  it('un producto por encargo dice su plazo', () => {
    const encargo = inyectarMetaProducto(html, { producto: { ...laptop, porEncargo: true, plazoEncargo: '5 a 7 días' }, settings, base: BASE, ruta: '/p/x' });
    expect(encargo).toMatch(/class="detail-stock">[^<]*5 a 7 días/);
  });

  it('un producto sin descripción no deja el hueco en blanco', () => {
    const pelado = inyectarMetaProducto(html, { producto: { ...laptop, description: '' }, settings, base: BASE, ruta: '/p/x' });
    expect(pelado).toContain('<div class="detail-desc">Sin descripción.</div>');
  });

  // Si el HTML no trae donde montar, la ficha se sirve igual: una tienda sin SEO vende, una
  // tienda caida no.
  it('sin punto de montaje devuelve el HTML con sus etiquetas y sin cuerpo', () => {
    const sinRoot = html.replace('<div id="root"></div>', '<div id="app"></div>');
    const r = inyectarMetaProducto(sinRoot, { producto: laptop, settings, base: BASE, ruta: '/p/x' });
    expect(r).toContain('<title>Dell Latitude 3190 · Laptops — Synaptic Tech</title>');
    expect(r).not.toContain('<h1 class="detail-name">');
  });
});

// Lo que Search Console pedía en Fichas de comerciantes y la tienda no decía: cuánto cuesta
// que llegue y qué pasa si lo devuelven. Los dos salen de Ajustes y los dos se callan mientras
// el dueño no los ponga, que es la diferencia entre no declarar y prometer lo que no es.
describe('envío y devoluciones en la oferta', () => {
  const conPoliticas = {
    ...settings,
    negocio: { ...(settings.negocio || {}), pais: 'DO' },
    envio: { activo: true, zonas: [{ id: 'z1', nombre: 'Santo Domingo', precio: 250 }], retiroEnTienda: false, direccionTienda: '', pedidoMinimo: 0 },
    devoluciones: { configurado: true, acepta: true, dias: 7, quienPaga: 'cliente', donde: 'tienda' },
  };
  const conPoliticasHtml = (producto = laptop) => inyectarMetaProducto(html, { producto, settings: conPoliticas, base: BASE, ruta: '/p/x' });

  it('sin configurar nada, la oferta sale como hasta hoy', () => {
    const oferta = schemaDe(inyectarMetaProducto(html, { producto: laptop, settings, base: BASE, ruta: '/p/x' })).offers;
    expect(oferta.shippingDetails).toBeUndefined();
    expect(oferta.hasMerchantReturnPolicy).toBeUndefined();
    // Y lo que ya funcionaba sigue igual.
    expect(oferta.price).toBe(7500);
    expect(oferta.priceCurrency).toBe('DOP');
  });

  it('con una sola zona, shippingDetails va suelto y no dentro de una lista', () => {
    const oferta = schemaDe(conPoliticasHtml()).offers;
    expect(Array.isArray(oferta.shippingDetails)).toBe(false);
    expect(oferta.shippingDetails.shippingRate).toEqual({ '@type': 'MonetaryAmount', value: 250, currency: 'DOP' });
    expect(oferta.shippingDetails.shippingDestination.addressRegion).toBe('Santo Domingo');
  });

  it('con varias zonas van todas', () => {
    const dos = { ...conPoliticas, envio: { ...conPoliticas.envio, zonas: [...conPoliticas.envio.zonas, { id: 'z2', nombre: 'Santiago', precio: 450 }] } };
    const oferta = schemaDe(inyectarMetaProducto(html, { producto: laptop, settings: dos, base: BASE, ruta: '/p/x' })).offers;
    expect(oferta.shippingDetails).toHaveLength(2);
  });

  it('declara la política de devolución', () => {
    const p = schemaDe(conPoliticasHtml()).offers.hasMerchantReturnPolicy;
    expect(p.merchantReturnDays).toBe(7);
    expect(p.applicableCountry).toBe('DO');
    expect(p.returnPolicyCategory).toBe('https://schema.org/MerchantReturnFiniteReturnWindow');
  });

  // Un mantenimiento de laptop no se envía por zonas ni se devuelve en siete días. Declararlo
  // sería prometer algo que no existe, y además `Service` ni siquiera admite esos campos.
  it('un servicio no lleva ninguno de los dos', () => {
    const oferta = schemaDe(inyectarMetaProducto(html, { producto: servicio, settings: conPoliticas, base: BASE, ruta: '/p/y' })).offers;
    expect(oferta.shippingDetails).toBeUndefined();
    expect(oferta.hasMerchantReturnPolicy).toBeUndefined();
  });

  it('sin el país en Ajustes no se publica ninguno de los dos', () => {
    const sinPais = { ...conPoliticas, negocio: {} };
    const oferta = schemaDe(inyectarMetaProducto(html, { producto: laptop, settings: sinPais, base: BASE, ruta: '/p/x' })).offers;
    expect(oferta.shippingDetails).toBeUndefined();
    expect(oferta.hasMerchantReturnPolicy).toBeUndefined();
  });
});
