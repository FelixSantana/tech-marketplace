import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  suplidorDe, destinoDe, motivoDeRechazo, esDireccionPrivada, decodificar, textoDeHtml,
  metaOpenGraph, precioPorPatron, precioDeVenta, ajustesDeImportacion,
  desdeWoo, desdeHtml, SUPLIDORES, slugPorDefecto, apiPorDefecto, fallaDeEstado,
  tablaDeSuplidores, monedaLocal, costoEnMonedaLocal, cifrasDeImportacion,
} = require('./importador.cjs');

const AJUSTES = { importacion: { margen: 40, redondeo: 50 } };

// Recortes de lo que devolvieron de verdad las dos tiendas el día que se escribió esto. Si
// alguna cambia su formato, lo que falla es la prueba y no la tienda del cliente.
const WOO = [{
  id: 131571,
  name: 'Dahua LM22-A200Y 22&#8243; LED FHD 100Hz HDMI VGA &#8211; Monitor Nuevo',
  sku: '230359',
  // Tal cual está guardado en la base del suplidor: markup roto que alguien pegó en su panel.
  short_description: '<p class="yoast-text-mark">data-start="501&#8243;&gt;ta-end="588&#8243;&gt;Monitor corto.</p>',
  description: '<p>Monitor <strong>Dahua</strong> de 22 pulgadas.</p><script>robar()</script>',
  prices: { price: '565000', regular_price: '565000', currency_code: 'DOP', currency_minor_unit: 2 },
  images: [{ src: 'https://dataimport.com/wp-content/uploads/a.png' }, { src: 'https://dataimport.com/wp-content/uploads/b.png' }],
  categories: [{ name: 'Monitores PC' }],
  attributes: [{ name: 'Garantía', terms: [{ name: '240 días' }] }],
  is_in_stock: true,
}];

const OMEGA = `<html><head>
<meta property="og:title" content="OMEGA TECH S.A. - Samsung - GAMING MONITOR 24&quot; CURVO" />
<meta property="og:description" content="MONITOR SAMSUNG 24&quot; ESSENTIAL CURVO FHD" />
<meta property="og:image" content="https://sis.omega.com.do/ProductImages/4b61.png" />
</head><body><div Class="price mb-sm">
  <div class="amount">$7,231.25</div>
</div></body></html>`;

describe('qué URLs se admiten', () => {
  it('reconoce a los dos suplidores, con y sin www', () => {
    expect(suplidorDe('https://dataimport.com/tienda/algo/').host).toBe('dataimport.com');
    expect(suplidorDe('https://www.dataimport.com/tienda/algo/').host).toBe('dataimport.com');
    expect(suplidorDe('https://tienda.omega.com.do/es/product/consul/107185').host).toBe('tienda.omega.com.do');
  });

  it('rechaza cualquier host que no esté en la lista', () => {
    expect(suplidorDe('https://cualquiera.com/producto')).toBe(null);
    // El clásico: un subdominio que TERMINA en el host permitido.
    expect(suplidorDe('https://dataimport.com.evil.net/tienda/x/')).toBe(null);
  });

  it('rechaza lo que no sea https', () => {
    expect(suplidorDe('http://dataimport.com/tienda/x/')).toBe(null);
    expect(suplidorDe('file:///etc/passwd')).toBe(null);
    expect(suplidorDe('ftp://dataimport.com/x')).toBe(null);
    expect(suplidorDe('no es una url')).toBe(null);
  });
});

describe('a dónde se pide el dato', () => {
  it('de una URL de WooCommerce sale la de su API, no la página', () => {
    const d = destinoDe('https://dataimport.com/tienda/dahua-lm22-a200y-22-led-fhd/');
    expect(d.tipo).toBe('json');
    expect(d.url).toBe('https://dataimport.com/wp-json/wc/store/v1/products?slug=dahua-lm22-a200y-22-led-fhd');
  });

  it('sin slug reconocible no hay a dónde ir', () => {
    expect(destinoDe('https://dataimport.com/')).toBe(null);
    expect(destinoDe('https://dataimport.com/carrito/')).toBe(null);
  });

  // La dirección que da el buscador de Data Import: el camino no lleva el slug y el producto
  // va en la consulta. Antes se perdía entera, porque suplidorDe solo miraba el camino.
  it('de una URL con SKU sale la API filtrada por SKU', () => {
    const d = destinoDe('https://dataimport.com/producto/?sku=60095');
    expect(d.tipo).toBe('json');
    expect(d.url).toBe('https://dataimport.com/wp-json/wc/store/v1/products?sku=60095');
  });

  it('el slug manda sobre el SKU: es la dirección canónica del producto', () => {
    const d = destinoDe('https://dataimport.com/tienda/un-monitor/?sku=60095');
    expect(d.url).toBe('https://dataimport.com/wp-json/wc/store/v1/products?slug=un-monitor');
  });

  it('un SKU con cosas raras no se usa: va dentro de una dirección', () => {
    for (const malo of ['../../etc', 'a b', 'x&y=1', '<script>', '', '   ']) {
      expect(destinoDe(`https://dataimport.com/producto/?sku=${encodeURIComponent(malo)}`)).toBe(null);
    }
  });

  it('acepta los SKU que se parecen a los de verdad', () => {
    for (const bueno of ['60095', 'ABC-123', 'lap.top_9']) {
      expect(destinoDe(`https://dataimport.com/producto/?sku=${bueno}`).url).toContain(`sku=${encodeURIComponent(bueno)}`);
    }
  });

  it('del suplidor sin API se pide su propia página', () => {
    const d = destinoDe('https://tienda.omega.com.do/es/product/consul/107185');
    expect(d.tipo).toBe('html');
    expect(d.url).toBe('https://tienda.omega.com.do/es/product/consul/107185');
  });
});

// No conocer la tienda y no entender el enlace son dos problemas distintos, y el dueño tiene
// que poder distinguirlos: lo primero se arregla en Ajustes, lo segundo copiando otra
// dirección. Los dos daban el mismo aviso, el de la tienda desconocida, y decirle que Data
// Import no está admitido con Data Import escrito en la lista de arriba parece un programa roto.
describe('por qué se rechaza una dirección', () => {
  it('una tienda que no está en la lista', () => {
    expect(motivoDeRechazo('https://cualquiera.com/producto/x/')).toBe('SUPLIDOR_NO_ADMITIDO');
    expect(motivoDeRechazo('https://dataimport.com.evil.net/tienda/x/')).toBe('SUPLIDOR_NO_ADMITIDO');
    expect(motivoDeRechazo('no es una url')).toBe('SUPLIDOR_NO_ADMITIDO');
  });

  it('una tienda admitida, pero un enlace que no es de producto', () => {
    expect(motivoDeRechazo('https://dataimport.com/')).toBe('ENLACE_NO_RECONOCIDO');
    expect(motivoDeRechazo('https://dataimport.com/carrito/')).toBe('ENLACE_NO_RECONOCIDO');
    expect(motivoDeRechazo('https://dataimport.com/producto/?sku=')).toBe('ENLACE_NO_RECONOCIDO');
  });

  it('un enlace que sí se puede importar no tiene motivo de rechazo', () => {
    expect(motivoDeRechazo('https://dataimport.com/tienda/un-monitor/')).toBe('');
    expect(motivoDeRechazo('https://dataimport.com/producto/?sku=60095')).toBe('');
    expect(motivoDeRechazo('https://tienda.omega.com.do/es/product/consul/107185')).toBe('');
  });

  it('http no es "enlace raro de una tienda conocida": es otra cosa y se rechaza entera', () => {
    expect(motivoDeRechazo('http://dataimport.com/tienda/x/')).toBe('SUPLIDOR_NO_ADMITIDO');
  });
});

describe('direcciones que no se pueden pedir', () => {
  it('bloquea lo interno, lo local y la de metadatos de la nube', () => {
    for (const ip of ['127.0.0.1', '10.0.0.5', '192.168.1.1', '172.16.0.1', '172.31.255.255',
      '169.254.169.254', '0.0.0.0', '100.64.0.1', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', 'basura']) {
      expect(esDireccionPrivada(ip), ip).toBe(true);
    }
  });

  it('deja pasar las públicas', () => {
    for (const ip of ['8.8.8.8', '104.21.0.1', '172.32.0.1', '192.167.1.1']) {
      expect(esDireccionPrivada(ip), ip).toBe(false);
    }
  });

  // El fallo que tuvo parado el importador de Data Import: la comprobación partía la dirección
  // por los puntos y lo que no quedaba en cuatro trozos se daba por privado. Una IPv6 no tiene
  // puntos, así que TODAS caían ahí. dataimport.com está detrás de Cloudflare y publica IPv6;
  // los otros dos suplidores no, y por eso ellos sí funcionaban y esto no se veía.
  it('deja pasar las IPv6 públicas, que es lo que estaba roto', () => {
    for (const ip of [
      '2606:4700:3108::ac42:291f', // la de dataimport.com, de verdad
      '2606:4700:3108::ac42:2ae1',
      '2001:4860:4860::8888',      // el DNS de Google
      '2a00:1450:4001:80e::200e',
      '2606:4700:3108:0000:0000:0000:ac42:291f', // la misma, escrita entera
      '[2606:4700::1]',            // entre corchetes, como en una URL
      '2606:4700::1%eth0',         // con zona
    ]) {
      expect(esDireccionPrivada(ip), ip).toBe(false);
    }
  });

  it('sigue cerrando las IPv6 que no se pueden pedir', () => {
    for (const ip of [
      '::', '::1', '0:0:0:0:0:0:0:1',
      'fe80::1', 'FE80::abcd', 'febf::1',        // enlace local, en todo su rango
      'fc00::1', 'fd12:3456::1',                 // local única
      'ff02::1', 'ff00::',                       // multidifusión
      '100::1',                                  // descarte
      '2001::1', '2001:db8::1',                  // Teredo y documentación
    ]) {
      expect(esDireccionPrivada(ip), ip).toBe(true);
    }
  });

  // Lo que de verdad hay que vigilar: una IPv4 interna disfrazada de IPv6. Se desenvuelve y se
  // juzga con las reglas de IPv4, porque si no, el agujero entra por aquí.
  it('desenvuelve la IPv4 que una IPv6 lleva escondida dentro', () => {
    for (const ip of [
      '::ffff:127.0.0.1', '::ffff:169.254.169.254', '::ffff:10.0.0.5', '::ffff:192.168.1.1',
      '::ffff:7f00:1',          // la misma 127.0.0.1, escrita en hexadecimal
      '::ffff:a9fe:a9fe',       // la de metadatos de la nube, en hexadecimal
      '::127.0.0.1',            // la forma en desuso
      '64:ff9b::169.254.169.254', // NAT64
      '64:ff9b::a9fe:a9fe',
      '2002:7f00:1::1',         // 6to4 envolviendo 127.0.0.1
      '2002:a9fe:a9fe::1',
    ]) {
      expect(esDireccionPrivada(ip), ip).toBe(true);
    }
    // Y la misma envoltura con una dirección pública dentro sí pasa: no se cierra por la forma.
    expect(esDireccionPrivada('::ffff:8.8.8.8')).toBe(false);
    expect(esDireccionPrivada('64:ff9b::8.8.8.8')).toBe(false);
  });

  it('lo que no se entiende se sigue cerrando', () => {
    for (const ip of ['basura', '', null, undefined, '1.2.3', '1.2.3.4.5', '999.1.1.1',
      '::ggg', '1::2::3', '2606:4700:3108:0:0:0:0:0:1', 'http://8.8.8.8', '::ffff:999.1.1.1']) {
      expect(esDireccionPrivada(ip), String(ip)).toBe(true);
    }
  });
});

describe('el precio de venta', () => {
  it('aplica el margen y sube al siguiente múltiplo', () => {
    // 5,650 + 40% = 7,910 → 7,950
    expect(precioDeVenta(5650, AJUSTES)).toBe(7950);
    // 8,300 + 40% = 11,620 → 11,650
    expect(precioDeVenta(8300, AJUSTES)).toBe(11650);
  });

  it('un múltiplo exacto no sube un escalón de más', () => {
    // 5,000 + 40% = 7,000, que ya es múltiplo de 50.
    expect(precioDeVenta(5000, AJUSTES)).toBe(7000);
  });

  it('sin redondeo deja la cifra exacta', () => {
    expect(precioDeVenta(1234.5, { importacion: { margen: 10, redondeo: 0 } })).toBe(1357.95);
  });

  it('sin costo no inventa precio', () => {
    expect(precioDeVenta(0, AJUSTES)).toBe(0);
    expect(precioDeVenta(-5, AJUSTES)).toBe(0);
  });

  it('un margen imposible cae al de por defecto en vez de disparar la cifra', () => {
    expect(ajustesDeImportacion({ importacion: { margen: 99999 } }).margen).toBe(40);
    expect(ajustesDeImportacion({ importacion: { margen: -3 } }).margen).toBe(40);
    expect(ajustesDeImportacion(null).margen).toBe(40);
  });
});

describe('de WooCommerce a un borrador', () => {
  const b = desdeWoo(WOO, SUPLIDORES['dataimport.com'], AJUSTES);

  it('divide por la unidad menor que declara el propio dato', () => {
    expect(b.costo).toBe(5650);
    expect(b.precioSugerido).toBe(7950);
  });

  it('si llegara sin unidad menor no multiplica el precio por cien', () => {
    const sinUnidad = [{ ...WOO[0], prices: { price: '565000', currency_code: 'DOP' } }];
    expect(desdeWoo(sinUnidad, SUPLIDORES['dataimport.com'], AJUSTES).costo).toBe(5650);
  });

  it('descifra las entidades del nombre', () => {
    expect(b.nombre).toBe('Dahua LM22-A200Y 22″ LED FHD 100Hz HDMI VGA – Monitor Nuevo');
  });

  it('trae garantía, SKU, categoría y fotos', () => {
    expect(b.garantia).toBe('240 días');
    expect(b.sku).toBe('230359');
    expect(b.categoriaOrigen).toBe('Monitores PC');
    expect(b.fotos).toHaveLength(2);
    expect(b.disponibleEnSuplidor).toBe(true);
  });

  it('la descripción no arrastra el contenido de un script', () => {
    expect(b.descripcion).toContain('Monitor Dahua de 22 pulgadas');
    expect(b.descripcion).not.toContain('robar');
  });

  // El suplidor tiene la descripción corta rota en su propia base. Se prefiere la larga, que es
  // el texto de verdad, y si aun así llegara basura de atributos, se limpia.
  it('prefiere la descripción larga a la corta', () => {
    expect(b.descripcion).not.toContain('Monitor corto');
  });

  it('si solo hay la corta, la limpia en vez de publicar el markup roto', () => {
    const soloCorta = [{ ...WOO[0], description: '' }];
    const d = desdeWoo(soloCorta, SUPLIDORES['dataimport.com'], AJUSTES).descripcion;
    expect(d).toBe('Monitor corto.');
    expect(d).not.toContain('data-start');
    expect(d).not.toContain('ta-end');
  });

  it('avisa cuando la moneda no es la del suplidor', () => {
    const enDolares = [{ ...WOO[0], prices: { ...WOO[0].prices, currency_code: 'USD' } }];
    expect(desdeWoo(enDolares, SUPLIDORES['dataimport.com'], AJUSTES).avisos).toContain('MONEDA_DISTINTA');
  });

  it('una respuesta vacía no es un producto', () => {
    expect(desdeWoo([], SUPLIDORES['dataimport.com'], AJUSTES)).toBe(null);
  });
});

describe('de una página HTML a un borrador', () => {
  const b = desdeHtml(OMEGA, SUPLIDORES['tienda.omega.com.do'], AJUSTES);

  it('saca el precio del patrón', () => {
    expect(b.costo).toBe(7231.25);
    // 7,231.25 + 40% = 10,123.75 → 10,150
    expect(b.precioSugerido).toBe(10150);
  });

  it('le quita el nombre de la empresa al título', () => {
    expect(b.nombre).toBe('Samsung - GAMING MONITOR 24" CURVO');
  });

  it('usa la moneda del suplidor, porque la página no la dice', () => {
    expect(b.moneda).toBe('DOP');
  });

  it('trae la única foto que publica', () => {
    expect(b.fotos).toEqual(['https://sis.omega.com.do/ProductImages/4b61.png']);
  });
});

// Esto es lo que separa un importador honesto de uno que publica basura: el día que el suplidor
// rediseñe su página, el patrón del precio deja de casar. Tiene que salir CERO y un aviso, para
// que el panel lo diga, y nunca un producto con precio cero metido sin que nadie lo note.
describe('cuando el suplidor cambia su maquetación', () => {
  it('no encuentra el precio y lo dice, en vez de inventarlo', () => {
    const rediseñada = OMEGA.replace(/class="amount"/i, 'class="valor-nuevo"');
    const b = desdeHtml(rediseñada, SUPLIDORES['tienda.omega.com.do'], AJUSTES);
    expect(b.costo).toBe(0);
    expect(b.precioSugerido).toBe(0);
    expect(b.avisos).toContain('SIN_PRECIO');
    // Y lo demás sigue sirviendo: el nombre y la foto no dependen del patrón.
    expect(b.nombre).toBe('Samsung - GAMING MONITOR 24" CURVO');
  });

  it('un precio que no es un número tampoco pasa', () => {
    expect(precioPorPatron('<div class="price"><div class="amount">consultar</div></div>', SUPLIDORES['tienda.omega.com.do'].precio)).toBe(0);
  });
});

describe('utilidades de texto', () => {
  it('descifra entidades numéricas y con nombre', () => {
    expect(decodificar('22&#8243; &amp; m&#xe1;s &ndash; fin')).toBe('22″ & más – fin');
  });

  it('deja el texto de un HTML sin etiquetas ni estilos', () => {
    expect(textoDeHtml('<style>p{color:red}</style><p>Hola</p><p>Adiós</p>')).toBe('Hola\nAdiós');
  });

  // El barrido de atributos rotos es lo bastante genérico como para dar miedo. Esto fija que no
  // se lleva por delante el texto normal de un producto, que va lleno de comillas de pulgadas.
  it('no se come texto legítimo con comillas ni comparaciones', () => {
    for (const t of ['Pantalla de 22" Full HD', 'Más de 100Hz > 60Hz de lo normal',
      'Medidas: 13.3" x 9" y pesa 1.2kg', 'Garantía="180 días" según el suplidor']) {
      expect(textoDeHtml(`<p>${t}</p>`), t).toBe(t);
    }
  });

  it('lee OpenGraph con los atributos en cualquier orden', () => {
    expect(metaOpenGraph('<meta content="X" property="og:title">', 'og:title')).toBe('X');
  });
});

// Añadir un suplidor de WooCommerce tiene que ser una línea: nombre, estrategia y moneda. El
// slug y la dirección de la API salen de los valores por defecto, y estas pruebas los fijan
// para que el día que se añada el tercero no haya que averiguarlos otra vez.
describe('los valores por defecto de un suplidor de WooCommerce', () => {
  it('el slug es el último trozo del camino, lo llame como lo llame cada tienda', () => {
    expect(slugPorDefecto('/producto/laptop-dell-3380/')).toBe('laptop-dell-3380');
    expect(slugPorDefecto('/product/laptop-dell-3380')).toBe('laptop-dell-3380');
    expect(slugPorDefecto('/tienda/laptop-dell-3380/')).toBe('laptop-dell-3380');
    expect(slugPorDefecto('/es/catalogo/categoria/monitor-22')).toBe('monitor-22');
    expect(slugPorDefecto('/producto/monitor%2022%22/')).toBe('monitor 22"');
  });

  it('sin camino no hay slug, y sin slug no se pide nada', () => {
    expect(slugPorDefecto('/')).toBe('');
    expect(slugPorDefecto('')).toBe('');
    expect(slugPorDefecto(null)).toBe('');
  });

  it('la dirección de la API es la de WooCommerce, con el slug escapado', () => {
    expect(apiPorDefecto('monitor 22"', 'tienda.example.com'))
      .toBe('https://tienda.example.com/wp-json/wc/store/v1/products?slug=monitor%2022%22');
  });

  it('un suplidor sin reglas propias sigue resolviendo su destino', () => {
    // Se monta uno de mentira sobre la misma tabla para no depender de los dos que ya hay.
    SUPLIDORES['prueba.example.com'] = { nombre: 'Prueba', estrategia: 'woocommerce', moneda: 'DOP' };
    try {
      const d = destinoDe('https://prueba.example.com/producto/teclado-k552/');
      expect(d.tipo).toBe('json');
      expect(d.url).toBe('https://prueba.example.com/wp-json/wc/store/v1/products?slug=teclado-k552');
      expect(d.cfg.moneda).toBe('DOP');
    } finally {
      delete SUPLIDORES['prueba.example.com'];
    }
  });
});

describe('tablaDeSuplidores', () => {
  const EXTRA = [{ host: 'suplidor-nuevo.example.net', moneda: 'USD', nombre: 'Nuevo' }];

  it('sin nada en Ajustes es exactamente la tabla del código', () => {
    expect(tablaDeSuplidores()).toBe(SUPLIDORES);
    expect(tablaDeSuplidores([])).toBe(SUPLIDORES);
    expect(tablaDeSuplidores(null)).toBe(SUPLIDORES);
  });

  it('suma los de Ajustes como WooCommerce', () => {
    const t = tablaDeSuplidores(EXTRA);
    expect(t['suplidor-nuevo.example.net']).toEqual({
      nombre: 'Nuevo', estrategia: 'woocommerce', moneda: 'USD', deAjustes: true,
    });
    expect(t['dataimport.com'].nombre).toBe('Data Import');
  });

  // Si no, cualquiera con el token podría cambiar la moneda de Data Import a USD desde los
  // ajustes y publicar su catálogo a sesenta veces el precio.
  it('los del código ganan a los de Ajustes', () => {
    const t = tablaDeSuplidores([{ host: 'dataimport.com', moneda: 'USD', nombre: 'Falso' }]);
    expect(t['dataimport.com'].nombre).toBe('Data Import');
    expect(t['dataimport.com'].moneda).toBe('DOP');
    expect(t['dataimport.com'].estrategia).toBe('woocommerce');
  });

  it('no deja pasar un host que no es público', () => {
    const t = tablaDeSuplidores([{ host: '169.254.169.254', moneda: 'DOP' }, { host: 'caja.local', moneda: 'DOP' }]);
    expect(Object.keys(t).sort()).toEqual(Object.keys(SUPLIDORES).sort());
  });

  it('suplidorDe reconoce uno de Ajustes, y solo cuando se le pasa', () => {
    expect(suplidorDe('https://suplidor-nuevo.example.net/producto/x/', EXTRA).host).toBe('suplidor-nuevo.example.net');
    expect(suplidorDe('https://suplidor-nuevo.example.net/producto/x/')).toBe(null);
  });

  it('destinoDe de uno de Ajustes apunta a la Store API', () => {
    const d = destinoDe('https://suplidor-nuevo.example.net/producto/teclado-k552/', EXTRA);
    expect(d.tipo).toBe('json');
    expect(d.url).toBe('https://suplidor-nuevo.example.net/wp-json/wc/store/v1/products?slug=teclado-k552');
    expect(d.cfg.moneda).toBe('USD');
  });

  it('un http sigue sin valer aunque el host esté en Ajustes', () => {
    expect(suplidorDe('http://suplidor-nuevo.example.net/producto/x/', EXTRA)).toBe(null);
  });
});

describe('convertir el costo de un suplidor en dólares', () => {
  const TASA = { venta: 62.2909, compra: 61.9267, fecha: '2026-12-11', fuente: 'BCRD', dias: 2, vieja: false };

  it('la moneda de la tienda es el peso mientras nadie diga otra cosa', () => {
    expect(monedaLocal(null)).toBe('DOP');
    expect(monedaLocal({})).toBe('DOP');
    expect(monedaLocal({ monedaBase: 'usd' })).toBe('USD');
    expect(monedaLocal({ monedaBase: 'pesos dominicanos' })).toBe('DOP');
  });

  it('un costo que ya viene en pesos no se toca', () => {
    expect(costoEnMonedaLocal(1050, 'DOP', AJUSTES, TASA)).toEqual({ monto: 1050, convertido: false, aviso: '' });
  });

  it('de dólares a pesos, con la tasa de venta', () => {
    expect(costoEnMonedaLocal(85, 'USD', AJUSTES, TASA)).toEqual({ monto: 5294.73, convertido: true, aviso: '' });
  });

  // El error que esto existe para impedir: sin conversión, US$85 con 40% de margen proponía
  // RD$150 —la cuenta hecha en dólares, la cifra leída en pesos—, cuando el costo real son
  // unos RD$5.300. Preferible no proponer nada.
  it('sin tasa no se propone precio, en vez de proponer uno cien veces menor', () => {
    const c = cifrasDeImportacion(85, 'USD', AJUSTES, null);
    expect(c.precioSugerido).toBe(0);
    expect(c.costoLocal).toBe(0);
    expect(c.aviso).toBe('SIN_TASA');
  });

  it('con tasa, el margen se aplica sobre los pesos', () => {
    const c = cifrasDeImportacion(85, 'USD', AJUSTES, TASA);
    expect(c.costoLocal).toBe(5294.73);
    expect(c.monedaLocal).toBe('DOP');
    expect(c.convertido).toBe(true);
    // 5294.73 × 1.40 = 7412.62 → al múltiplo de 50 de arriba.
    expect(c.precioSugerido).toBe(7450);
    expect(c.tasa).toEqual({ venta: 62.2909, fecha: '2026-12-11', fuente: 'BCRD', dias: 2 });
  });

  it('una tasa vieja sirve igual, pero lo dice', () => {
    const c = cifrasDeImportacion(85, 'USD', AJUSTES, { ...TASA, dias: 9, vieja: true });
    expect(c.precioSugerido).toBe(7450);
    expect(c.aviso).toBe('TASA_VIEJA');
  });

  // El Banco Central publica el dólar y nada más. Inventarse un cambio cruzado para que salga
  // un número es exactamente lo que no se puede hacer.
  it('una moneda que no se sabe cambiar no se cambia a ojo', () => {
    const c = cifrasDeImportacion(85, 'EUR', AJUSTES, TASA);
    expect(c.precioSugerido).toBe(0);
    expect(c.aviso).toBe('MONEDA_SIN_CAMBIO');
    expect(costoEnMonedaLocal(85, 'USD', { monedaBase: 'EUR' }, TASA).aviso).toBe('MONEDA_SIN_CAMBIO');
  });

  it('desdeHtml cuelga del borrador la cuenta entera', () => {
    const cfg = { nombre: 'X', moneda: 'USD', decimal: ',', precio: /price">([\d.,]+)/ };
    const b = desdeHtml('<meta property="og:title" content="Laptop"><span class="price">85,00</span>', cfg, AJUSTES, TASA);
    expect(b.costo).toBe(85);
    expect(b.moneda).toBe('USD');
    expect(b.costoLocal).toBe(5294.73);
    expect(b.precioSugerido).toBe(7450);
    expect(b.avisos).toEqual([]);
  });

  it('desdeWoo también, y avisa cuando no pudo convertir', () => {
    const woo = [{ name: 'Teclado', prices: { price: '8500', currency_code: 'USD', currency_minor_unit: 2 } }];
    const b = desdeWoo(woo, { nombre: 'X', moneda: 'USD' }, AJUSTES, null);
    expect(b.costo).toBe(85);
    expect(b.precioSugerido).toBe(0);
    expect(b.avisos).toContain('SIN_TASA');
  });
});

describe('Laptop Supply USA', () => {
  const cfg = SUPLIDORES['laptopsupplyusa.com'];

  it('está en la tabla, en dólares y leyendo el HTML', () => {
    expect(cfg.estrategia).toBe('html');
    expect(cfg.moneda).toBe('USD');
    expect(cfg.decimal).toBe(',');
  });

  // Odoo, no WooCommerce: el destino es la propia página.
  it('su destino es la página, no una API', () => {
    const d = destinoDe('https://laptopsupplyusa.com/shop/ls000810-mini-laptop-hp-probook-x360-11-g5-celeron-4gb-128ssd-986?category=2');
    expect(d.tipo).toBe('html');
    expect(d.url).toBe('https://laptopsupplyusa.com/shop/ls000810-mini-laptop-hp-probook-x360-11-g5-celeron-4gb-128ssd-986');
  });

  // Copiado de su página real. Lo que importa aquí es la coma: leída como separador de miles,
  // 85,00 se convierte en 8.500 y el producto se publica a cien veces su costo.
  const PAGINA = '<meta property="og:title" content="MINI LAPTOP HP ProBook X360 11 G5 CELERON 4GB 128SSD   "/>'
    + '<meta property="og:image" content="https://laptopsupplyusa.com/web/image/product.template/986/image_1024?unique=c412a14"/>'
    + '<span class="oe_default_price ms-1 d-none" data-oe-type="monetary"><span class="oe_currency_value">120,00</span></span>'
    + '<p class="mb-0 small text-primary"><span class="product-price" data-oe-type="monetary" data-oe-expression="combination_info[&#39;price&#39;]">$ <span class="oe_currency_value">85,00</span></span></p>';

  it('lee 85.00 dólares, no 8.500', () => {
    expect(precioPorPatron(PAGINA, cfg.precio, cfg.decimal)).toBe(85);
  });

  it('el borrador sale completo', () => {
    const TASA = { venta: 62.2909, fecha: '2026-12-11', fuente: 'BCRD', dias: 2, vieja: false };
    const b = desdeHtml(PAGINA, cfg, AJUSTES, TASA);
    expect(b.nombre).toBe('MINI LAPTOP HP ProBook X360 11 G5 CELERON 4GB 128SSD');
    expect(b.costo).toBe(85);
    expect(b.costoLocal).toBe(5294.73);
    expect(b.precioSugerido).toBe(7450);
    expect(b.fotos).toEqual(['https://laptopsupplyusa.com/web/image/product.template/986/image_1024?unique=c412a14']);
    expect(b.avisos).toEqual([]);
  });

  // Su página trae ocho `oe_currency_value`; el de arriba es el precio tachado de antes de la
  // oferta. El patrón se ancla a `product-price` justamente para no coger ese.
  it('no coge el precio tachado que va antes en la página', () => {
    expect(precioPorPatron(PAGINA, cfg.precio, cfg.decimal)).not.toBe(120);
  });

  it('si rediseñan la página, devuelve cero y lo dice', () => {
    const b = desdeHtml('<meta property="og:title" content="Algo"/><div>sin precio</div>', cfg, AJUSTES, null);
    expect(b.costo).toBe(0);
    expect(b.precioSugerido).toBe(0);
    expect(b.avisos).toEqual(['SIN_PRECIO']);
  });
});

describe('precioPorPatron con coma decimal', () => {
  const P = /precio: ([\d.,]+)/;

  it('con punto decimal, la coma son los miles', () => {
    expect(precioPorPatron('precio: 7,231.25', P)).toBe(7231.25);
    expect(precioPorPatron('precio: 85.00', P)).toBe(85);
  });

  it('con coma decimal, el punto son los miles', () => {
    expect(precioPorPatron('precio: 85,00', P, ',')).toBe(85);
    expect(precioPorPatron('precio: 7.231,25', P, ',')).toBe(7231.25);
    expect(precioPorPatron('precio: 940,00', P, ',')).toBe(940);
  });

  it('la misma cifra significa cosas distintas según el suplidor, y por eso se declara', () => {
    expect(precioPorPatron('precio: 1.250', P)).toBe(1.25);
    expect(precioPorPatron('precio: 1.250', P, ',')).toBe(1250);
  });
});

describe('fallaDeEstado', () => {
  // La historia: Data Import puso Imunify360 y empezó a responder 403 al importador. El panel
  // decía "prueba de nuevo en un rato", así que el dueño se quedó pulsando el botón. Un 403 no
  // lo cura esperar; solo lo levanta el suplidor autorizándonos.
  it('un 403 y un 401 son "no te quiero", no "vuelve luego"', () => {
    expect(fallaDeEstado(403)).toBe('SUPLIDOR_NIEGA');
    expect(fallaDeEstado(401)).toBe('SUPLIDOR_NIEGA');
  });

  it('un 429 sí es "vas muy rápido"', () => {
    expect(fallaDeEstado(429)).toBe('SUPLIDOR_SATURADO');
  });

  it('cualquier otro fallo no se interpreta', () => {
    for (const s of [400, 404, 410, 500, 502, 503]) expect(fallaDeEstado(s)).toBe('RESPUESTA_INVALIDA');
  });

  it('aguanta lo que no es un número', () => {
    for (const s of [undefined, null, '', 'ay', NaN, {}]) expect(fallaDeEstado(s)).toBe('RESPUESTA_INVALIDA');
  });

  it('acepta el estado como texto, que es como llega de algunos clientes', () => {
    expect(fallaDeEstado('403')).toBe('SUPLIDOR_NIEGA');
  });
});
