// Logica de dominio de las ordenes, sin HTTP: construccion de lineas y descuento de inventario.
// Vive aparte del handler para poder probarse sin levantar un servidor ni tocar Redis.

// El texto que escribe un cliente se guarda SIN etiquetas.
//
// React las escapa al pintarlas, asi que en la web nunca hubo riesgo. Pero ese mismo nombre
// sale despues por otras puertas que no escapan nada: el mensaje de WhatsApp, el PDF de una
// cotizacion, una exportacion. Guardar "<img src=x onerror=...>" como nombre de cliente es
// guardar una trampa para la puerta que se abra manana.
//
// Se quitan SOLO los signos < y >, no lo que haya entre ellos. Sin ellos no se puede formar
// una etiqueta, que es todo lo que hace falta. Borrar el contenido —/<[^>]*>/— se comia texto
// legitimo: "entregar < 5pm, portón > el azul" perdia media frase, y unas notas de entrega
// mutiladas son un problema de verdad frente a un riesgo que ya esta cerrado.
function cleanText(value, max = 500) {
  return String(value || '').replace(/[<>]/g, '').trim().slice(0, max);
}
function money(value) { const n = Number(value); return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : 0; }
function catalogMap(catalog) { return new Map((catalog.products || []).map((p) => [String(p.id), p])); }

function hasVariants(p) { return Array.isArray(p.variants) && p.variants.length > 0; }
// Lo que se trae por encargo no sale de ningun almacen: no tiene stock que comprobar ni que
// descontar. Ver src/lib/vitrina.js para el porque.
const { esPorEncargo, MAX_POR_ENCARGO } = (() => {
  const v = require('./vitrina.cjs');
  return { esPorEncargo: v.esPorEncargo, MAX_POR_ENCARGO: 20 };
})();
function getVariants(p) { return Array.isArray(p.variants) ? p.variants : []; }
function findVariant(p, variantId) { if (!variantId) return null; return getVariants(p).find((v) => String(v.id) === String(variantId)) || null; }
function variantStock(v) { const n = Number(v.stockQty); return Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0; }
function sumVariantStock(p) { return getVariants(p).reduce((s, v) => s + variantStock(v), 0); }

// Con variantes el stock del producto es la suma; sin ellas, el comportamiento de siempre.
function getStock(product) {
  if (hasVariants(product)) return sumVariantStock(product);
  const raw = product.stockQty ?? product.stock;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
}

// --- Apartados ---
// Un pedido registrado retiene sus unidades hasta que se completa (y se descuentan de verdad)
// o se cancela (y se liberan). Sin esto, dos clientes podian pedir la ultima unidad a la vez.
const ESTADOS_QUE_RETIENEN = ['pending', 'paid', 'shipped'];
const claveArticulo = (productId, variantId) => `${productId}::${variantId || ''}`;

function reservasDeOrdenes(orders) {
  const mapa = {};
  for (const orden of orders || []) {
    // inventoryDeducted: el stock ya bajo, no se cuenta dos veces.
    if (orden.inventoryDeducted) continue;
    if (!ESTADOS_QUE_RETIENEN.includes(orden.status)) continue;
    for (const linea of orden.products || []) {
      // Ni una linea suelta ni una de encargo apartan nada: no salen de ningun almacen.
      if (!linea.productId || linea.porEncargo) continue;
      const k = claveArticulo(linea.productId, linea.variantId);
      mapa[k] = (mapa[k] || 0) + Math.max(0, Math.floor(Number(linea.quantity) || 0));
    }
  }
  return mapa;
}

const apartadoDe = (reservas, productId, variantId) => Math.max(0, Math.floor(Number((reservas || {})[claveArticulo(productId, variantId)]) || 0));

// Un producto con variantes obliga a elegir una: no hay precio ni stock a nivel de producto.
function resolveVariant(product, raw) {
  if (!hasVariants(product)) return { variant: null, variantId: null };
  const variantId = raw.variantId ?? null;
  if (!variantId) throw new Error('VARIANT_REQUIRED');
  const variant = findVariant(product, variantId);
  if (!variant) throw new Error('INVALID_VARIANT');
  return { variant, variantId: String(variantId) };
}

// El eje y la etiqueta se copian congelados, igual que ya se copiaba el nombre del producto:
// una orden debe seguir diciendo que se vendio aunque el catalogo cambie despues.
function makeLine(product, variant, variantId, quantity, unitPrice, nameOverride) {
  const line = {
    productId: product.id,
    // Queda escrito en la linea: la orden puede completarse meses despues, cuando el producto
    // ya no exista o haya dejado de ser por encargo, y el inventario no debe tocarse igual.
    ...(esPorEncargo(product) ? { porEncargo: true } : {}),
    variantId: variantId || null,
    name: cleanText(nameOverride || product.name, 180),
    quantity,
    unitPrice,
    subtotal: money(unitPrice * quantity),
  };
  if (variant) {
    line.variantAxis = cleanText(product.variantAxis || 'Variante', 60);
    line.variantLabel = cleanText(variant.label, 120);
  }
  return line;
}

function buildPublicItems(inputItems, catalog, reservas) {
  const map = catalogMap(catalog);
  if (!Array.isArray(inputItems) || !inputItems.length) throw new Error('ORDER_PRODUCTS_REQUIRED');
  const items = [];
  const pedidoHastaAhora = {}; // varias lineas del mismo articulo compiten por el mismo cupo
  for (const raw of inputItems) {
    const product = map.get(String(raw.productId || raw.id));
    const quantity = Math.floor(Number(raw.quantity || raw.qty || 0));
    if (!product || quantity < 1 || quantity > 999) throw new Error('INVALID_PRODUCT');
    const { variant, variantId } = resolveVariant(product, raw);
    const k = claveArticulo(product.id, variantId);
    pedidoHastaAhora[k] = (pedidoHastaAhora[k] || 0) + quantity;
    // Por encargo no se comprueba stock —no lo hay—, pero sí un tope: sin ninguno, un error de
    // tecleo se convierte en un pedido de 500 laptops que hay que cancelar a mano.
    if (esPorEncargo(product)) {
      if (pedidoHastaAhora[k] > MAX_POR_ENCARGO) throw new Error('TOPE_POR_ENCARGO');
    } else {
      const enStock = variant ? variantStock(variant) : Number(product.stockQty ?? product.stock ?? 0);
      const available = enStock - apartadoDe(reservas, product.id, variantId);
      if (enStock >= 0 && pedidoHastaAhora[k] > available) throw new Error('INSUFFICIENT_STOCK');
    }
    const unitPrice = money(variant ? variant.price : product.price);
    // Precio 0 no es gratis: es un producto sin precio puesto. La tienda lo enseña como
    // "Precio a consultar" y sin boton de comprar, pero eso es la tarjeta, no una cerradura:
    // quien mande el pedido a mano tiene que chocar aqui. Un precio mal tecleado no puede
    // convertirse en una venta por cero pesos.
    if (unitPrice <= 0) throw new Error('PRECIO_NO_DISPONIBLE');
    items.push(makeLine(product, variant, variantId, quantity, unitPrice));
  }
  return items;
}

// Una linea SUELTA: algo que se vende y no esta en el catalogo. Un servicio, una instalacion,
// un plan mensual, un equipo que se compro para ese cliente concreto. La mitad del trabajo de
// un revendedor es eso, y hasta ahora una orden solo admitia productos publicados.
//
// Lleva productId en null a proposito, y por eso el descuento de inventario la salta: no hay
// nada que descontar de algo que no existe en el almacen.
function makeLineSuelta(raw) {
  const name = cleanText(raw.name || raw.descripcion, 180);
  if (!name) throw new Error('INVALID_PRODUCT');
  const quantity = Math.max(1, Math.floor(Number(raw.quantity || raw.qty || 1)));
  const unitPrice = money(raw.unitPrice ?? raw.price ?? raw.precio);
  return { productId: null, variantId: null, name, quantity, unitPrice, subtotal: money(unitPrice * quantity), suelta: true };
}

function buildAdminItems(inputItems, catalog) {
  const map = catalogMap(catalog);
  if (!Array.isArray(inputItems) || !inputItems.length) throw new Error('ORDER_PRODUCTS_REQUIRED');
  return inputItems.map((raw) => {
    // Sin productId se entiende que es una linea suelta, no un producto que falta: asi una
    // cotizacion con servicios puede convertirse en orden sin inventarse productos de catalogo.
    if (!raw.productId && !raw.id) return makeLineSuelta(raw);
    const product = map.get(String(raw.productId || raw.id));
    if (!product) throw new Error('INVALID_PRODUCT');
    const { variant, variantId } = resolveVariant(product, raw);
    const quantity = Math.max(1, Math.floor(Number(raw.quantity || raw.qty || 1)));
    const unitPrice = money(raw.unitPrice ?? raw.price ?? (variant ? variant.price : product.price));
    return makeLine(product, variant, variantId, quantity, unitPrice, raw.name);
  });
}

// Valida TODAS las lineas antes de descontar ninguna: nunca deja el inventario a medias.
function applyInventoryDeduction(catalog, order) {
  const products = Array.isArray(catalog.products)
    ? catalog.products.map((p) => (hasVariants(p) ? { ...p, variants: getVariants(p).map((v) => ({ ...v })) } : { ...p }))
    : [];
  const map = new Map(products.map((p) => [String(p.id), p]));
  const lines = order.products || [];

  // Se suman las cantidades por articulo: una orden puede traer dos lineas del mismo producto
  // o de la misma variante, y validarlas por separado dejaba pasar mas de lo que hay.
  const pedido = new Map();
  for (const item of lines) {
    // Ni las lineas sueltas ni las de encargo tocan el inventario: no hay nada que descontar.
    if (!item.productId || item.porEncargo) continue;
    const clave = `${item.productId}::${item.variantId || ''}`;
    const antes = pedido.get(clave);
    const quantity = Math.max(0, Math.floor(Number(item.quantity || 0)));
    if (antes) antes.quantity += quantity;
    else pedido.set(clave, { productId: item.productId, variantId: item.variantId || null, quantity });
  }

  for (const item of pedido.values()) {
    const product = map.get(String(item.productId));
    if (!product) throw new Error('INVENTORY_PRODUCT_NOT_FOUND');
    const quantity = item.quantity;
    if (hasVariants(product)) {
      // Orden vieja de un producto que gano variantes despues: el stockQty del producto ya es
      // solo un espejo, descontar ahi no bajaria el inventario real de ninguna variante.
      if (!item.variantId) throw new Error('INVENTORY_VARIANT_UNKNOWN');
      const variant = findVariant(product, item.variantId);
      if (!variant) throw new Error('INVENTORY_VARIANT_NOT_FOUND');
      if (quantity > variantStock(variant)) throw new Error('INSUFFICIENT_STOCK_ON_COMPLETION');
    } else {
      const stock = getStock(product);
      if (stock === null) throw new Error('INVENTORY_NOT_CONFIGURED');
      if (quantity > stock) throw new Error('INSUFFICIENT_STOCK_ON_COMPLETION');
    }
  }

  for (const item of pedido.values()) {
    const product = map.get(String(item.productId));
    const quantity = item.quantity;
    if (hasVariants(product)) {
      const variant = findVariant(product, item.variantId);
      variant.stockQty = variantStock(variant) - quantity;
      product.stockQty = sumVariantStock(product); // espejo
    } else {
      const nextStock = getStock(product) - quantity;
      product.stockQty = nextStock;
      if (Object.prototype.hasOwnProperty.call(product, 'stock')) product.stock = nextStock;
    }
  }

  return { ...catalog, products };
}

module.exports = { cleanText, money, getStock, hasVariants, claveArticulo, reservasDeOrdenes, apartadoDe, buildPublicItems, buildAdminItems, applyInventoryDeduction };
