import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { buildPublicItems, buildAdminItems, applyInventoryDeduction, cleanText, reservasDeOrdenes } = require('./orders-logic.cjs');

const catalogo = () => ({
  products: [
    { id: 'p1', name: 'Mouse', price: 1200, stockQty: 5 },
    {
      id: 'p2', name: 'Laptop', price: 18000, stockQty: 4, variantAxis: 'Capacidad',
      variants: [
        { id: 'v1', label: '256GB SSD', price: 18000, stockQty: 3 },
        { id: 'v2', label: '512GB SSD', price: 22000, stockQty: 1 },
      ],
    },
  ],
});

describe('buildPublicItems', () => {
  it('mantiene el camino sin variantes', () => {
    const [item] = buildPublicItems([{ productId: 'p1', quantity: 2 }], catalogo());
    expect(item).toMatchObject({ productId: 'p1', quantity: 2, unitPrice: 1200, subtotal: 2400 });
    expect(item.variantId).toBeNull();
  });

  it('congela eje y etiqueta de la variante, y toma su precio', () => {
    const [item] = buildPublicItems([{ productId: 'p2', variantId: 'v2', quantity: 1 }], catalogo());
    expect(item).toMatchObject({
      productId: 'p2', variantId: 'v2', variantAxis: 'Capacidad', variantLabel: '512GB SSD',
      unitPrice: 22000, subtotal: 22000,
    });
  });

  it('rechaza pedir un producto con variantes sin elegir una', () => {
    expect(() => buildPublicItems([{ productId: 'p2', quantity: 1 }], catalogo())).toThrow('VARIANT_REQUIRED');
  });

  it('rechaza una variante inexistente', () => {
    expect(() => buildPublicItems([{ productId: 'p2', variantId: 'nope', quantity: 1 }], catalogo())).toThrow('INVALID_VARIANT');
  });

  it('valida el stock contra la variante, no contra la suma del producto', () => {
    // el producto suma 4 en total, pero la variante v2 solo tiene 1
    expect(() => buildPublicItems([{ productId: 'p2', variantId: 'v2', quantity: 2 }], catalogo())).toThrow('INSUFFICIENT_STOCK');
  });

  it('acepta hasta el stock exacto de la variante', () => {
    const [item] = buildPublicItems([{ productId: 'p2', variantId: 'v1', quantity: 3 }], catalogo());
    expect(item.quantity).toBe(3);
  });
});

describe('buildAdminItems', () => {
  it('resuelve la variante y conserva el precio que fije el admin', () => {
    const [item] = buildAdminItems([{ productId: 'p2', variantId: 'v1', quantity: 1, unitPrice: 15000 }], catalogo());
    expect(item).toMatchObject({ variantId: 'v1', variantLabel: '256GB SSD', unitPrice: 15000 });
  });

  it('rechaza una variante inexistente', () => {
    expect(() => buildAdminItems([{ productId: 'p2', variantId: 'nope', quantity: 1 }], catalogo())).toThrow('INVALID_VARIANT');
  });
});

describe('applyInventoryDeduction', () => {
  it('descuenta de la variante correcta y deja las demas intactas', () => {
    const orden = { products: [{ productId: 'p2', variantId: 'v1', quantity: 2 }] };
    const siguiente = applyInventoryDeduction(catalogo(), orden);
    const laptop = siguiente.products.find((p) => p.id === 'p2');
    expect(laptop.variants.find((v) => v.id === 'v1').stockQty).toBe(1);
    expect(laptop.variants.find((v) => v.id === 'v2').stockQty).toBe(1);
  });

  it('actualiza el espejo stockQty del producto tras descontar', () => {
    const orden = { products: [{ productId: 'p2', variantId: 'v1', quantity: 2 }] };
    const siguiente = applyInventoryDeduction(catalogo(), orden);
    expect(siguiente.products.find((p) => p.id === 'p2').stockQty).toBe(2);
  });

  it('mantiene el descuento por producto cuando la linea no trae variante', () => {
    const orden = { products: [{ productId: 'p1', quantity: 2 }] };
    const siguiente = applyInventoryDeduction(catalogo(), orden);
    expect(siguiente.products.find((p) => p.id === 'p1').stockQty).toBe(3);
  });

  it('falla si una linea vieja sin variante apunta a un producto que ahora tiene variantes', () => {
    const orden = { products: [{ productId: 'p2', quantity: 1 }] };
    expect(() => applyInventoryDeduction(catalogo(), orden)).toThrow('INVENTORY_VARIANT_UNKNOWN');
  });

  it('falla si la variante de la orden ya no existe', () => {
    const orden = { products: [{ productId: 'p2', variantId: 'borrada', quantity: 1 }] };
    expect(() => applyInventoryDeduction(catalogo(), orden)).toThrow('INVENTORY_VARIANT_NOT_FOUND');
  });

  it('no descuenta nada si una linea de varias no alcanza', () => {
    const orden = { products: [
      { productId: 'p2', variantId: 'v1', quantity: 1 },
      { productId: 'p2', variantId: 'v2', quantity: 5 },
    ] };
    expect(() => applyInventoryDeduction(catalogo(), orden)).toThrow('INSUFFICIENT_STOCK_ON_COMPLETION');
  });

  it('no muta el catalogo recibido', () => {
    const original = catalogo();
    applyInventoryDeduction(original, { products: [{ productId: 'p2', variantId: 'v1', quantity: 2 }] });
    expect(original.products.find((p) => p.id === 'p2').variants.find((v) => v.id === 'v1').stockQty).toBe(3);
  });
});

describe('applyInventoryDeduction — varias lineas del mismo articulo', () => {
  it('rechaza dos lineas de la misma variante que juntas superan el stock', () => {
    // v256 tiene 3: cada linea pasa por separado, la suma no
    const orden = { products: [
      { productId: 'p2', variantId: 'v1', quantity: 2 },
      { productId: 'p2', variantId: 'v1', quantity: 2 },
    ] };
    expect(() => applyInventoryDeduction(catalogo(), orden)).toThrow('INSUFFICIENT_STOCK_ON_COMPLETION');
  });

  it('rechaza dos lineas del mismo producto sin variantes que juntas superan el stock', () => {
    // p1 tiene 5
    const orden = { products: [
      { productId: 'p1', quantity: 3 },
      { productId: 'p1', quantity: 3 },
    ] };
    expect(() => applyInventoryDeduction(catalogo(), orden)).toThrow('INSUFFICIENT_STOCK_ON_COMPLETION');
  });

  it('acepta dos lineas que juntas caben, y descuenta la suma', () => {
    const orden = { products: [
      { productId: 'p2', variantId: 'v1', quantity: 2 },
      { productId: 'p2', variantId: 'v1', quantity: 1 },
    ] };
    const siguiente = applyInventoryDeduction(catalogo(), orden);
    const laptop = siguiente.products.find((p) => p.id === 'p2');
    expect(laptop.variants.find((v) => v.id === 'v1').stockQty).toBe(0);
    expect(laptop.stockQty).toBe(1);
  });

  it('no mezcla el cupo de dos variantes distintas del mismo producto', () => {
    const orden = { products: [
      { productId: 'p2', variantId: 'v1', quantity: 3 },
      { productId: 'p2', variantId: 'v2', quantity: 1 },
    ] };
    const siguiente = applyInventoryDeduction(catalogo(), orden);
    expect(siguiente.products.find((p) => p.id === 'p2').variants.map((v) => v.stockQty)).toEqual([0, 0]);
  });
});

describe('un producto sin precio no se puede comprar', () => {
  // La tarjeta lo enseña como "Precio a consultar" y sin botón de carrito, pero eso es la
  // tarjeta: quien mande el pedido a mano tiene que chocar con el servidor. Un precio mal
  // tecleado no puede convertirse en una venta por cero pesos.
  const catalogo = {
    products: [
      { id: 'sin', name: 'Sin precio', price: 0, stockQty: 5 },
      { id: 'con', name: 'Con precio', price: 1200, stockQty: 5 },
      { id: 'mix', name: 'Variantes', stockQty: 5, variants: [{ id: 'a', label: 'A', price: 0, stockQty: 3 }, { id: 'b', label: 'B', price: 900, stockQty: 3 }] },
    ],
    settings: {},
  };

  it('rechaza el pedido de un producto a 0', () => {
    expect(() => buildPublicItems([{ productId: 'sin', quantity: 1 }], catalogo, {})).toThrow('PRECIO_NO_DISPONIBLE');
  });

  it('rechaza la variante sin precio y acepta la que sí lo tiene', () => {
    expect(() => buildPublicItems([{ productId: 'mix', variantId: 'a', quantity: 1 }], catalogo, {})).toThrow('PRECIO_NO_DISPONIBLE');
    expect(buildPublicItems([{ productId: 'mix', variantId: 'b', quantity: 1 }], catalogo, {})[0].unitPrice).toBe(900);
  });

  it('no estorba a un pedido normal', () => {
    expect(buildPublicItems([{ productId: 'con', quantity: 2 }], catalogo, {})[0].subtotal).toBe(2400);
  });

  it('un carrito con uno bueno y uno sin precio se cae entero', () => {
    // Mejor rechazarlo todo que entregar medio pedido sin avisar.
    expect(() => buildPublicItems([{ productId: 'con', quantity: 1 }, { productId: 'sin', quantity: 1 }], catalogo, {})).toThrow('PRECIO_NO_DISPONIBLE');
  });
});

describe('el texto del cliente se guarda sin etiquetas', () => {
  // React las escapa al pintarlas, así que en la web nunca hubo riesgo. Pero ese mismo nombre
  // sale por puertas que no escapan nada: el mensaje de WhatsApp, un PDF, una exportación.
  it('deja el texto sin poder formar una etiqueta', () => {
    expect(cleanText('<img src=x onerror=alert(1)>Juan')).toBe('img src=x onerror=alert(1)Juan');
    expect(cleanText('<script>alert(1)</script>')).toBe('scriptalert(1)/script');
    expect(cleanText('Juan')).not.toContain('<');
  });

  it('no se come el texto que hay entre los signos', () => {
    // Borrar <...> entero mutilaba notas de entrega de verdad: "entregar < 5pm, portón > el
    // azul" se quedaba en "entregar  el azul".
    expect(cleanText('entregar < 5pm, portón > el azul')).toBe('entregar  5pm, portón  el azul');
  });

  it('no estropea un nombre normal, con acentos y signos', () => {
    expect(cleanText('José Pérez-Núñez (Oficina #3)')).toBe('José Pérez-Núñez (Oficina #3)');
    expect(cleanText('Entregar 2do piso, timbre "B"')).toBe('Entregar 2do piso, timbre "B"');
  });

  it('sigue recortando al máximo pedido', () => {
    expect(cleanText('A'.repeat(900), 120)).toHaveLength(120);
  });
});

describe('líneas sueltas: lo que se vende y no está en el catálogo', () => {
  // Un servicio, una instalación, un plan mensual, un equipo comprado para ese cliente. Media
  // cotización de un revendedor es eso, y una orden solo admitía productos publicados.
  const catalogo = { products: [{ id: 'p1', name: 'Laptop', price: 5000, stockQty: 4 }], settings: {} };

  it('una línea sin productId se acepta con su nombre y su precio', () => {
    const [l] = buildAdminItems([{ name: 'Instalación en sitio', quantity: 2, unitPrice: 1500 }], catalogo);
    expect(l).toMatchObject({ productId: null, name: 'Instalación en sitio', quantity: 2, unitPrice: 1500, subtotal: 3000, suelta: true });
  });

  it('una línea suelta sin nombre sigue siendo un error', () => {
    expect(() => buildAdminItems([{ quantity: 1, unitPrice: 100 }], catalogo)).toThrow('INVALID_PRODUCT');
  });

  it('un productId que no existe sigue fallando: eso es un producto borrado, no una línea suelta', () => {
    expect(() => buildAdminItems([{ productId: 'fantasma', quantity: 1 }], catalogo)).toThrow('INVALID_PRODUCT');
  });

  it('se mezclan con productos del catálogo en la misma orden', () => {
    const items = buildAdminItems([{ productId: 'p1', quantity: 1 }, { name: 'Traslado', quantity: 1, unitPrice: 800 }], catalogo);
    expect(items.map((i) => i.productId)).toEqual(['p1', null]);
    expect(items.reduce((s, i) => s + i.subtotal, 0)).toBe(5800);
  });

  it('NO tocan el inventario al completar la orden', () => {
    const orden = { products: buildAdminItems([{ productId: 'p1', quantity: 2 }, { name: 'Traslado', quantity: 1, unitPrice: 800 }], catalogo) };
    const despues = applyInventoryDeduction(catalogo, orden);
    expect(despues.products[0].stockQty).toBe(2);
  });

  it('NO apartan unidades de nada', () => {
    const orden = { status: 'pending', products: [{ productId: null, variantId: null, quantity: 5 }] };
    expect(reservasDeOrdenes([orden])).toEqual({});
  });
});

describe('productos por encargo', () => {
  // No salen del almacén: se compran cuando el cliente los pide. Así que no se comprueba
  // stock, no se aparta nada y completar la orden no descuenta inventario.
  const catalogo = {
    products: [
      { id: 'enc', name: 'Laptop por encargo', price: 30000, stockQty: 0, porEncargo: true },
      { id: 'nor', name: 'Laptop en almacén', price: 5000, stockQty: 1 },
    ],
    settings: {},
  };

  it('se puede pedir aunque el stock sea 0', () => {
    const [l] = buildPublicItems([{ productId: 'enc', quantity: 3 }], catalogo, {});
    expect(l).toMatchObject({ productId: 'enc', quantity: 3, porEncargo: true });
  });

  it('el de almacén sigue respetando su stock', () => {
    expect(() => buildPublicItems([{ productId: 'nor', quantity: 2 }], catalogo, {})).toThrow('INSUFFICIENT_STOCK');
  });

  it('tiene tope, para que un error de tecleo no sea un pedido de 500', () => {
    expect(() => buildPublicItems([{ productId: 'enc', quantity: 21 }], catalogo, {})).toThrow('TOPE_POR_ENCARGO');
    expect(buildPublicItems([{ productId: 'enc', quantity: 20 }], catalogo, {})[0].quantity).toBe(20);
  });

  it('no aparta unidades', () => {
    const orden = { status: 'pending', products: buildPublicItems([{ productId: 'enc', quantity: 5 }], catalogo, {}) };
    expect(reservasDeOrdenes([orden])).toEqual({});
  });

  it('completar la orden NO le descuenta inventario', () => {
    const orden = { products: buildPublicItems([{ productId: 'enc', quantity: 4 }], catalogo, {}) };
    const despues = applyInventoryDeduction(catalogo, orden);
    expect(despues.products.find((p) => p.id === 'enc').stockQty).toBe(0);
  });

  it('en la misma orden, el de almacén sí se descuenta y el de encargo no', () => {
    const orden = { products: buildPublicItems([{ productId: 'enc', quantity: 2 }, { productId: 'nor', quantity: 1 }], catalogo, {}) };
    const despues = applyInventoryDeduction(catalogo, orden);
    expect(despues.products.find((p) => p.id === 'nor').stockQty).toBe(0);
    expect(despues.products.find((p) => p.id === 'enc').stockQty).toBe(0);
  });

  it('la marca viaja en la línea, no se relee del catálogo', () => {
    // Una orden puede completarse meses después, cuando el producto ya no exista o haya dejado
    // de ser por encargo. El inventario no debe tocarse igual.
    const orden = { products: buildPublicItems([{ productId: 'enc', quantity: 1 }], catalogo, {}) };
    const sinEseProducto = { products: [catalogo.products[1]], settings: {} };
    expect(() => applyInventoryDeduction(sinEseProducto, orden)).not.toThrow();
  });
});
