import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { inyectarPortada, descripcionDePortada, listaEstructurada, MAX_PRODUCTOS } = require('./portada-html.cjs');

const BASE = 'https://mi-tienda.com';
const HTML = [
  '<!doctype html>',
  '<html lang="es">',
  '  <head>',
  '    <title>Mi tienda</title>',
  '    <meta name="description" content="La de siempre" />',
  '  </head>',
  '  <body>',
  '    <div id="root"></div>',
  '    <script type="module" src="/assets/index-abc.js"></script>',
  '  </body>',
  '</html>',
].join('\n');

const CATALOGO = {
  settings: { storeName: 'Repuestos La Romana', tagline: 'Piezas para tu carro', currency: 'RD$' },
  products: [
    { id: 'p_1_aaaaaa', name: 'Bujía NGK', price: 450, category: 'Motor', images: ['https://fotos.test/bujia.jpg'], description: 'Para motores de 4 cilindros' },
    { id: 'p_2_bbbbbb', name: 'Filtro de aceite', price: 300, category: 'Motor', images: [] },
  ],
};

const html = inyectarPortada(HTML, { catalog: CATALOGO, base: BASE });

describe('los productos en el HTML de la portada', () => {
  it('ahora están, que es todo el punto', () => {
    // Antes la portada era un div vacio: un rastreador que no ejecuta JavaScript no veia una
    // sola palabra de lo que la tienda vende.
    expect(html).toContain('Bujía NGK');
    expect(html).toContain('Filtro de aceite');
  });

  it('cada uno con un enlace de verdad a su ficha', () => {
    // Son los enlaces que reparten autoridad hacia las paginas de producto.
    expect(html).toContain('href="/p/bujia-ngk-aaaaaa"');
    expect(html).toContain('href="/p/filtro-de-aceite-bbbbbb"');
  });

  it('el nombre es un encabezado, no un div cualquiera', () => {
    expect(html).toMatch(/<h2 class="card-name"><a href="\/p\/bujia-ngk-aaaaaa">Bujía NGK<\/a><\/h2>/);
  });

  it('van dentro de #root, para que React los sustituya', () => {
    // Fuera de #root se quedarian para siempre y el visitante veria el catalogo dos veces.
    expect(html).toMatch(/<div id="root"><header class="hero">/);
    expect(html).toMatch(/<main><div class="catalogo">/);
    expect(html).toMatch(/<div class="catalogo-cuerpo"><div class="grid">/);
  });

  it('con el precio y la moneda de la tienda', () => {
    expect(html).toContain('<span class="currency">RD$</span>450');
  });

  it('un producto sin foto no deja una imagen rota', () => {
    expect(html).toContain('<span class="placeholder">Sin imagen</span>');
  });

  it('escapa lo que el dueño escribió', () => {
    const malo = inyectarPortada(HTML, { catalog: { settings: {}, products: [{ id: 'p_9_cccccc', name: '<script>alert(1)</script>' }] }, base: BASE });
    expect(malo).not.toContain('<script>alert(1)');
    expect(malo).toContain('&lt;script&gt;');
  });

  it('pone tope al tamaño de la página', () => {
    // Un catalogo de mil dejaria una portada de varios megas que el rastreador puede cortar.
    const muchos = { settings: {}, products: Array.from({ length: 400 }, (_, i) => ({ id: `p_${i}_zzzzzz`, name: `Producto ${i}`, price: 10 })) };
    const grande = inyectarPortada(HTML, { catalog: muchos, base: BASE });
    expect((grande.match(/class="card"/g) || []).length).toBe(MAX_PRODUCTOS);
  });
});

describe('la descripción de la portada', () => {
  it('lleva el nombre, el lema y cuántos productos hay', () => {
    expect(descripcionDePortada(CATALOGO)).toBe('Repuestos La Romana: Piezas para tu carro. 2 productos disponibles para pedir por WhatsApp.');
  });

  it('sustituye la que traía el HTML compilado', () => {
    expect(html).not.toContain('La de siempre');
    expect(html).toContain('Repuestos La Romana: Piezas para tu carro.');
  });

  it('concuerda en singular', () => {
    const uno = { ...CATALOGO, products: [CATALOGO.products[0]] };
    expect(descripcionDePortada(uno)).toContain('1 producto disponible');
  });

  it('no inventa nada cuando la tienda está vacía', () => {
    expect(descripcionDePortada({ settings: {}, products: [] })).toBe('Mi tienda.');
  });

  it('no se pasa de largo, que Google la cortaría', () => {
    const largo = { settings: { storeName: 'A'.repeat(90), tagline: 'B'.repeat(200) }, products: [] };
    expect(descripcionDePortada(largo).length).toBeLessThanOrEqual(160);
  });
});

describe('los datos estructurados', () => {
  const lista = listaEstructurada(CATALOGO, BASE);

  it('son una lista de productos con URL absoluta', () => {
    expect(lista['@type']).toBe('ItemList');
    expect(lista.numberOfItems).toBe(2);
    expect(lista.itemListElement[0].item.url).toBe(`${BASE}/p/bujia-ngk-aaaaaa`);
  });

  // Esta prueba afirmaba lo contrario y por eso el fallo sobrevivió a la tanda que lo creó:
  // daba por bueno que con "RD$" no se declarara moneda. Pero una oferta con precio y sin
  // `priceCurrency` no es una oferta prudente, es una oferta inválida, y Google marcó así los
  // 42 productos de la portada en el informe de Fichas de comerciantes. El símbolo que el dueño
  // escribe en Ajustes se traduce a su código ISO.
  it('declara la moneda en código ISO a partir del símbolo', () => {
    expect(lista.itemListElement[0].item.offers.priceCurrency).toBe('DOP');
    const conIso = listaEstructurada({ ...CATALOGO, settings: { ...CATALOGO.settings, currency: 'USD' } }, BASE);
    expect(conIso.itemListElement[0].item.offers.priceCurrency).toBe('USD');
  });

  // La portada y la ficha tienen que decir el mismo tipo del mismo producto: si una dijera
  // Product y la otra Service, Google se queda con la contradicción.
  it('un servicio se declara Service también en la lista de la portada', () => {
    const conServicio = listaEstructurada({
      ...CATALOGO,
      products: [{ id: 'p_7_svc001', name: 'Mantenimiento de laptop', category: 'Servicios', price: 1500, esServicio: true, estado: { nivel: 'nuevo' } }],
    }, BASE);
    const item = conServicio.itemListElement[0].item;
    expect(item['@type']).toBe('Service');
    expect(item.itemCondition).toBeUndefined();
    expect(item.offers.availability).toBeUndefined();
    // Lo que sí lleva: cuánto cuesta.
    expect(item.offers).toMatchObject({ price: 1500, priceCurrency: 'DOP' });
  });

  it('un producto normal sigue declarando existencias en la lista', () => {
    expect(lista.itemListElement[0].item['@type']).toBe('Product');
    expect(lista.itemListElement[0].item.offers.availability).toBe('https://schema.org/InStock');
  });

  // Antes que una moneda adivinada, ninguna oferta: "$" vale pesos o dólares según el país.
  it('no publica oferta cuando la moneda no se puede saber', () => {
    const ambigua = listaEstructurada({ ...CATALOGO, settings: { ...CATALOGO.settings, currency: '$' } }, BASE);
    expect(ambigua.itemListElement[0].item.offers).toBeUndefined();
    // El producto se sigue publicando: lo que se calla es el precio, no la existencia.
    expect(ambigua.itemListElement[0].item.name).toBeTruthy();
  });

  it('usa el precio más bajo cuando hay variantes', () => {
    const conVariantes = { settings: { currency: 'RD$' }, products: [{ id: 'p_1_aaaaaa', name: 'Camiseta', variants: [{ price: 800 }, { price: 500 }] }] };
    expect(listaEstructurada(conVariantes, BASE).itemListElement[0].item.offers.price).toBe(500);
  });

  // El guardián de la regresión: no basta con que el primero lleve moneda. El fallo original
  // afectaba a los 42 productos a la vez, así que esto los recorre todos. Una oferta con precio
  // y sin moneda es inválida para Google, y así marcó la portada entera.
  it('ninguna oferta sale sin moneda', () => {
    const muchos = { ...CATALOGO, products: Array.from({ length: 12 }, (_, i) => ({ id: `p_${i}_aaaaaa`, name: `Producto ${i}`, price: 100 * (i + 1), category: i % 2 ? 'Laptops' : 'Mouse' })) };
    const todos = listaEstructurada(muchos, BASE).itemListElement;
    expect(todos).toHaveLength(12);
    const sinMoneda = todos.filter((e) => e.item.offers && !e.item.offers.priceCurrency);
    expect(sinMoneda).toEqual([]);
    const conPrecio = todos.filter((e) => e.item.offers);
    expect(conPrecio).toHaveLength(12);
  });

  it('no se publica una lista vacía', () => {
    expect(listaEstructurada({ settings: {}, products: [] }, BASE)).toBe(null);
  });

  it('van en el HTML, que es donde Google los lee sin renderizar', () => {
    expect(html).toContain('application/ld+json');
    expect(html).toContain('"@type":"ItemList"');
  });

  it('no deja cerrar la etiqueta desde dentro', () => {
    const malo = inyectarPortada(HTML, { catalog: { settings: {}, products: [{ id: 'p_9_cccccc', name: '</script><img onerror=x>' }] }, base: BASE });
    expect(malo).not.toContain('</script><img');
  });
});

describe('cuando algo no cuadra', () => {
  it('devuelve el HTML intacto si no encuentra dónde inyectar', () => {
    // La portada tiene que seguir sirviendose pase lo que pase: una tienda sin SEO vende, una
    // tienda caida no.
    const otro = '<html><head></head><body><div id="otra-cosa"></div></body></html>';
    expect(inyectarPortada(otro, { catalog: CATALOGO, base: BASE })).toBe(otro);
  });

  it('aguanta un catálogo roto', () => {
    for (const cat of [null, {}, { products: null }, { products: [null, { id: 'x' }, { name: 'sin id' }] }]) {
      expect(() => inyectarPortada(HTML, { catalog: cat, base: BASE })).not.toThrow();
    }
  });

  // Una tienda recien instalada no tiene nada que listar, pero sigue teniendo nombre: el
  // encabezado se pinta igual, y lo que no se pinta es la rejilla ni los chips.
  it('sin productos no pinta ni rejilla ni categorías', () => {
    const vacia = inyectarPortada(HTML, { catalog: { settings: { storeName: 'Tienda' }, products: [] }, base: BASE });
    expect(vacia).toContain('<h1 class="brand-name">Tienda</h1>');
    expect(vacia).not.toContain('class="grid"');
    expect(vacia).not.toContain('class="cats"');
    // Sin rejilla tampoco hay <main>: un main vacio es una caja de aire en la pagina.
    expect(vacia).not.toContain('<main>');
  });

  // Hay productos, pero ninguno tiene categoria. La columna no se pinta y la rejilla se queda
  // con todo el ancho: un hueco de 214px vacio a la izquierda seria peor que no tener columna.
  it('con productos pero sin categorías, la rejilla va sola', () => {
    const html = inyectarPortada(HTML, {
      catalog: { settings: { storeName: 'Tienda' }, products: [{ id: 'p_1_aaaaaa', name: 'Un equipo', price: 100 }] },
      base: BASE,
    });
    expect(html).toContain('class="grid"');
    expect(html).not.toContain('class="cats"');
    expect(html).toContain('<main><div class="catalogo"><div class="catalogo-cuerpo">');
  });
});

describe('el escaparate en el HTML servido', () => {
  const conVitrina = {
    settings: { storeName: 'Tienda', currency: 'DOP' },
    products: [
      { id: 'p_1_aaaaaa', name: 'Normal', price: 1000, stockQty: 9 },
      { id: 'p_2_bbbbbb', name: 'Destacado', price: 2000, stockQty: 9, destacado: true },
      { id: 'p_3_cccccc', name: 'En oferta', price: 5000, precioAntes: 10000, stockQty: 9 },
      { id: 'p_4_dddddd', name: 'Usado', price: 3000, stockQty: 9, estado: { nivel: 'con-detalles', nota: 'Marca en la tapa' } },
      { id: 'p_5_eeeeee', name: 'Nuevo de paquete', price: 4000, stockQty: 9, estado: { nivel: 'nuevo', nota: '' } },
    ],
  };
  const servido = inyectarPortada(HTML, { catalog: conVitrina, base: BASE });
  const lista = listaEstructurada(conVitrina, BASE);

  it('el destacado va primero, igual que en la tienda', () => {
    // Si el HTML servido ordenara distinto, el rastreador y la persona verian catalogos
    // diferentes.
    expect(lista.itemListElement[0].item.name).toBe('Destacado');
  });

  it('la oferta sale tachada, igual que la pinta React', () => {
    // Si no, durante el parpadeo el precio parece cambiar solo.
    expect(servido).toContain('<span class="precio-antes">DOP 10,000</span>');
  });

  it('un producto sin oferta no lleva tachado', () => {
    const solo = inyectarPortada(HTML, { catalog: { settings: {}, products: [conVitrina.products[0]] }, base: BASE });
    expect(solo).not.toContain('precio-antes');
  });

  it('el estado viaja como itemCondition, que es lo que Google lee', () => {
    const porNombre = (n) => lista.itemListElement.find((e) => e.item.name === n).item;
    expect(porNombre('Usado').itemCondition).toBe('https://schema.org/UsedCondition');
    expect(porNombre('Nuevo de paquete').itemCondition).toBe('https://schema.org/NewCondition');
  });

  it('sin estado declarado no se afirma ninguna condición', () => {
    // Suponer "nuevo" por defecto en una tienda de usados seria mentir en los resultados.
    const porNombre = (n) => lista.itemListElement.find((e) => e.item.name === n).item;
    expect(porNombre('Normal').itemCondition).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// El encabezado y los enlaces de categoría
// ---------------------------------------------------------------------------

const CON_CATEGORIAS = {
  settings: { storeName: 'Synaptic Tech', tagline: 'Tecnología al alcance de tu bolsillo', currency: 'RD$', whatsapp: '18095551234', negocio: { direccion: 'Calle Villa Bendición #2', horario: 'Lun a Sáb - 09:00 am a 06:00 pm' } },
  products: [
    { id: 'p_1_aaaaaa', name: 'Dell Latitude 3190', price: 12500, category: 'Laptops' },
    { id: 'p_2_bbbbbb', name: 'HP ProBook', price: 15000, category: 'Laptops' },
    { id: 'p_3_cccccc', name: 'Mouse Logitech', price: 700, category: 'Mouse' },
    { id: 'p_4_dddddd', name: 'HP 200 G4', price: 22000, category: 'ALL IN ONE' },
  ],
};

describe('el encabezado de la portada', () => {
  const portada = inyectarPortada(HTML, { catalog: CON_CATEGORIAS, base: BASE });

  // Antes no habia ningun h1 en el HTML servido: la pagina no declaraba de que trata en
  // ninguna parte del marcado, solo las tarjetas con sus h2.
  it('lleva un h1 con el nombre de la tienda', () => {
    expect(portada).toContain('<h1 class="brand-name">Synaptic Tech</h1>');
  });

  it('y el lema debajo, con las mismas clases que pinta React', () => {
    expect(portada).toContain('<div class="tagline">Tecnología al alcance de tu bolsillo</div>');
    // El lema NO lleva la clase del nombre: en telefono se calla, que es lo de siempre.
    expect(portada).not.toContain('tagline-tienda');
  });

  it('enlaza cada categoría, que es lo que hace que esas páginas se puedan descubrir', () => {
    expect(portada).toContain('href="/c/laptops"');
    expect(portada).toContain('href="/c/mouse"');
    expect(portada).toContain('href="/c/all-in-one"');
  });

  it('con "Todos" marcado como activo y con la cuenta de productos', () => {
    expect(portada).toContain('<a class="cat active" href="/"><span class="cat-nombre">Todos</span><span class="cat-n">');
  });

  it('"Todos" cuenta todos los productos del catálogo', () => {
    expect(portada).toContain('<span class="cat-nombre">Todos</span><span class="cat-n">4</span>');
  });

  it('cada categoría dice cuántos productos tiene', () => {
    expect(portada).toContain('<span class="cat-nombre">Laptops</span><span class="cat-n">2</span>');
    expect(portada).toContain('<span class="cat-nombre">Mouse</span><span class="cat-n">1</span>');
  });

  // Laptops tiene dos y las otras una: va primero aunque en el catálogo no esté primera.
  it('la que más productos tiene va delante', () => {
    const orden = [...portada.matchAll(/<span class="cat-nombre">([^<]+)</g)].map((m) => m[1]);
    expect(orden).toEqual(['Todos', 'Laptops', 'ALL IN ONE', 'Mouse']);
  });

  // El <nav> ya se anuncia como "Categorías": sin aria-hidden se oiria dos veces seguidas.
  it('el título de la columna no se le repite a quien usa lector de pantalla', () => {
    expect(portada).toContain('<nav class="cats" aria-label="Categorías"><span class="cats-titulo" aria-hidden="true">Categorías</span>');
  });

  it('publica los datos del negocio para la búsqueda local', () => {
    // Se inyectaban desde el navegador, asi que Google solo los veia en su segunda pasada.
    expect(portada).toContain('"@type":"Store"');
    expect(portada).toContain('Calle Villa Bendición #2');
  });

  it('el título sale de los ajustes y no del que trae el build', () => {
    expect(portada).toContain('<title>Synaptic Tech — Tecnología al alcance de tu bolsillo</title>');
    expect(portada).not.toContain('<title>Mi tienda</title>');
  });

  it('con su canónica apuntando a la portada', () => {
    expect(portada).toContain(`<link rel="canonical" href="${BASE}/" />`);
  });
});

describe('la página de una categoría', () => {
  const laptops = inyectarPortada(HTML, { catalog: CON_CATEGORIAS, base: BASE, categoria: 'Laptops' });

  it('solo lista los productos de esa categoría', () => {
    expect(laptops).toContain('Dell Latitude 3190');
    expect(laptops).toContain('HP ProBook');
    expect(laptops).not.toContain('Mouse Logitech');
    expect(laptops).not.toContain('HP 200 G4');
  });

  // La pagina trata de las laptops, no del negocio: por eso el h1 es la categoria y el nombre
  // de la tienda baja a la linea de debajo. Header.jsx hace exactamente lo mismo.
  it('el h1 es la categoría', () => {
    expect(laptops).toContain('<h1 class="brand-name">Laptops</h1>');
    // Con su clase propia: en telefono el lema se calla y el nombre del negocio no, porque
    // sin el la pagina diria "Laptops" sin decir de quien.
    expect(laptops).toContain('<div class="tagline tagline-tienda">Synaptic Tech</div>');
  });

  it('el título empieza por la categoría, que es la palabra que se buscó', () => {
    expect(laptops).toContain('<title>Laptops — Synaptic Tech</title>');
  });

  it('la canónica y og:url apuntan a la categoría y no a la portada', () => {
    expect(laptops).toContain(`<link rel="canonical" href="${BASE}/c/laptops" />`);
    expect(laptops).toContain(`content="${BASE}/c/laptops"`);
  });

  it('la descripción dice la categoría y cuántos hay', () => {
    expect(descripcionDePortada(CON_CATEGORIAS, 'Laptops')).toBe('Laptops en Synaptic Tech. 2 productos disponibles para pedir por WhatsApp.');
  });

  it('lleva la miga de pan, para que Google enseñe Inicio › Laptops', () => {
    expect(laptops).toContain('"@type":"BreadcrumbList"');
    expect(laptops).toContain(`"item":"${BASE}/c/laptops"`);
  });

  // Repetir el negocio en las doce categorias no suma: diluye. La portada es su sitio.
  it('no repite los datos del negocio', () => {
    expect(laptops).not.toContain('"@type":"Store"');
  });

  it('su enlace sale marcado y el de Todos no', () => {
    expect(laptops).toContain('<a class="cat active" href="/c/laptops"><span class="cat-nombre">Laptops</span>');
    expect(laptops).toContain('<a class="cat" href="/"><span class="cat-nombre">Todos</span>');
  });

  it('la lista estructurada también va filtrada', () => {
    const lista = listaEstructurada(CON_CATEGORIAS, BASE, 'Laptops');
    expect(lista.numberOfItems).toBe(2);
    expect(lista.name).toBe('Laptops');
    expect(lista.itemListElement.map((e) => e.item.name)).toEqual(['Dell Latitude 3190', 'HP ProBook']);
  });

  it('una categoría sin productos no revienta', () => {
    expect(() => inyectarPortada(HTML, { catalog: CON_CATEGORIAS, base: BASE, categoria: 'Televisores' })).not.toThrow();
  });
});
