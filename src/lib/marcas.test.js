import { describe, it, expect } from 'vitest';
import { marcaEnNombre, marcasDisponibles, propuestasDeMarca, MARCAS_CONOCIDAS } from './marcas';

const prod = (name, extra = {}) => ({ id: `p_${name.length}_${Math.random().toString(36).slice(2, 7)}`, name, ...extra });

describe('la marca que se lee en el nombre', () => {
  it('la saca de los nombres de verdad del catálogo', () => {
    const casos = [
      ['Headset Gamer Fantech HQ53 – Negro', 'Fantech'],
      ['Monitor Dahua LM22-A200Y 22" – Full HD 100Hz', 'Dahua'],
      ['Impresora Epson L1250 EcoTank – Tinta continua, WiFi', 'Epson'],
      ['CPU HP ELITEDESK 800 G3 TINY', 'HP'],
      ['LENOVO ThinkCentre M720q', 'Lenovo'],
      ['CARGADOR DELL PLUG FINO', 'Dell'],
      ['Adaptador DisplayPort a VGA Venlogic EP-D616 – Full HD', 'Venlogic'],
    ];
    for (const [nombre, marca] of casos) expect(marcaEnNombre(nombre), nombre).toBe(marca);
  });

  // Lo que de verdad justifica que esto exista: saber cuándo callarse.
  it('con dos marcas en el nombre no hay una marca', () => {
    expect(marcaEnNombre('MOUSE DELL/HP ORIGINALES')).toBe('');
    expect(marcaEnNombre('Teclado Dell y mouse Logitech')).toBe('');
  });

  it('un estándar o un conector no es un fabricante', () => {
    for (const n of ['CABLE HDMI', 'CABLE HDMI 4K', 'CABLE DISPLAYPORT', 'CABLES VGA ORIGINALES',
      'DISCO DURO SATA 1TB 3.5 HDD', 'DISCO DURO SSD M.2 180GB', 'Router Wi-Fi 4 300Mbps']) {
      expect(marcaEnNombre(n), n).toBe('');
    }
  });

  it('un surtido no tiene marca, aunque dentro suene alguna', () => {
    for (const n of ['TECLADO USB VARIOS MODELOS', 'MONITOR DE 17´´  VARIADOS',
      'Mouse USB usado – modelo mixto', 'Teclados Dell variados']) {
      expect(marcaEnNombre(n), n).toBe('');
    }
  });

  // Este es el caso grave, y no es un aviso de Google: es decir que un producto lo fabricó
  // alguien que no lo fabricó.
  it('una imitación no lleva la marca del original', () => {
    expect(marcaEnNombre('Aipods Pro 3 Certificados')).toBe('');
    expect(MARCAS_CONOCIDAS).toContain('Apple');
  });

  it('no casa dentro de otra palabra', () => {
    // "HP" dentro de "SHARP", "LG" dentro de "ALGO".
    expect(marcaEnNombre('Monitor SHARP de 17')).toBe('');
    expect(marcaEnNombre('ALGO que no es nada')).toBe('');
    // Pero pegada a un guion o a un paréntesis sí, que es como se escribe de verdad.
    expect(marcaEnNombre('Laptop (HP) 250 G8')).toBe('HP');
    expect(marcaEnNombre('Teclado-Dell inalámbrico')).toBe('Dell');
  });

  it('da igual cómo esté escrita y si lleva tildes', () => {
    expect(marcaEnNombre('impresora térmica aokia ak-3358')).toBe('Aokia');
    expect(marcaEnNombre('MICRÓFONO GAMER FANTECH')).toBe('Fantech');
  });

  it('aguanta lo que no es un nombre', () => {
    for (const v of ['', '   ', null, undefined, 123]) expect(marcaEnNombre(v), String(v)).toBe('');
  });
});

describe('contra qué marcas se busca', () => {
  // Una tienda que venda algo que no está en la lista se cubre sola: en cuanto escribe la
  // marca en un producto, los demás de esa marca se reconocen.
  it('las que el dueño ya escribió cuentan igual que las conocidas', () => {
    const catalogo = [prod('Teclado Mecánico Keychron K2', { marca: 'Keychron' }), prod('Mouse Keychron M3')];
    expect(marcaEnNombre('Mouse Keychron M3')).toBe('');
    expect(marcaEnNombre('Mouse Keychron M3', marcasDisponibles(catalogo))).toBe('Keychron');
  });

  it('las suyas van primero y no se repiten', () => {
    const lista = marcasDisponibles([prod('x', { marca: 'dell' })]);
    expect(lista[0]).toBe('dell');
    expect(lista.filter((m) => m.toLowerCase() === 'dell')).toHaveLength(1);
  });
});

describe('lo que se le propone al dueño', () => {
  const catalogo = [
    prod('Mouse Dell MS116 USB – Nuevo'),
    prod('CABLE HDMI'),
    prod('Headset Gamer Fantech HQ53', { marca: 'Fantech' }),
    prod('Mantenimiento de laptop', { esServicio: true }),
    prod('Monitor Dahua LM22-A200Y'),
  ];

  it('solo los que no tienen marca puesta', () => {
    const { propuestas } = propuestasDeMarca(catalogo);
    expect(propuestas.map((p) => p.marca)).toEqual(['Dell', 'Dahua']);
  });

  // Un servicio no tiene fabricante. "Mantenimiento de laptop marca Dell" no significa nada.
  it('los servicios se quedan fuera', () => {
    const todos = [...propuestasDeMarca(catalogo).propuestas, ...propuestasDeMarca(catalogo).sinMarca];
    expect(todos.some((p) => p.nombre === 'Mantenimiento de laptop')).toBe(false);
  });

  it('dice también cuáles se quedan sin marca, para que se vea que no se inventó', () => {
    const { sinMarca } = propuestasDeMarca(catalogo);
    expect(sinMarca.map((p) => p.nombre)).toEqual(['CABLE HDMI']);
  });

  it('no se rompe con un catálogo vacío o raro', () => {
    for (const v of [[], null, undefined, [null, {}, { id: 'x' }]]) {
      expect(() => propuestasDeMarca(v)).not.toThrow();
    }
    expect(propuestasDeMarca([]).propuestas).toEqual([]);
  });
});
