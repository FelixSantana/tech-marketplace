import { describe, it, expect } from 'vitest';
import { categoriaPropuesta, origenDeLaPropuesta } from './clasificar';

// Las de la tienda de ejemplo, tal como las escribió su dueño: con mayúsculas raras, con
// singulares y plurales mezclados. El clasificador tiene que entenderse con eso, no con una
// lista ideal.
const CATS = ['ALL IN ONE', 'Accesorios', 'Bocina', 'CPU', 'Cables', 'Cargadores', 'Cases',
  'Discos', 'Impresoras', 'Laptops', 'Monitores', 'Mouse', 'Redes', 'Servicios', 'Sillas', 'Tablets'];
const prop = (nombre, origen = '') => categoriaPropuesta(nombre, origen, CATS);

describe('la categoría que se deduce del nombre', () => {
  it('cada tipo de producto cae donde va', () => {
    expect(prop('Laptop Dell Latitude 5400 Core i5')).toBe('Laptops');
    expect(prop('Mouse Gamer Fantech G13 – 4800 DPI')).toBe('Mouse');
    expect(prop('CABLE HDMI 4K')).toBe('Cables');
    expect(prop('Monitor Dahua LM22-A200Y 22"')).toBe('Monitores');
    expect(prop('Impresora Epson L1250 EcoTank')).toBe('Impresoras');
    expect(prop('DISCO DURO SATA 2TB 3.5 HDD')).toBe('Discos');
    expect(prop('CARGADOR DELL PLUG ANCHO')).toBe('Cargadores');
    expect(prop('Case Gaming XCON S270-6B ATX')).toBe('Cases');
    expect(prop('SILLA GAMING FANTECH GC-192')).toBe('Sillas');
    expect(prop('Bocina Havit M69 Negra Bluetooth')).toBe('Bocina');
    expect(prop('Router Wi-Fi 4 300Mbps')).toBe('Redes');
    expect(prop('Tablet M HORSE PAD17 PRO')).toBe('Tablets');
    expect(prop('ALL IN ONE HP PRO ONE 600 G6')).toBe('ALL IN ONE');
  });

  it('el plural y el singular se entienden en las dos direcciones', () => {
    expect(prop('CABLE DISPLAYPORT')).toBe('Cables');      // cable -> Cables
    expect(prop('Bocina portátil')).toBe('Bocina');        // bocina -> Bocina
  });

  it('no le importan los acentos ni las mayúsculas', () => {
    expect(prop('MONITOR DE 17´´ VARIADOS')).toBe('Monitores');
    expect(prop('impresora láser pantum')).toBe('Impresoras');
  });
});

// EL ERROR QUE MAS CARO SALE: mandar el producto a una categoría donde nadie lo busca. Estos
// casos salieron de medir el clasificador contra el catálogo real; los cuatro fallaban.
describe('las confusiones que de verdad ocurrían', () => {
  // "Mantenimiento de CPU de escritorio" no es una CPU. El verbo va delante del aparato.
  it('un servicio no se confunde con el aparato que nombra', () => {
    expect(prop('Mantenimiento de CPU de escritorio')).toBe('Servicios');
    expect(prop('Mantenimiento de laptop')).toBe('Servicios');
    expect(prop('Reparación de impresoras')).toBe('Servicios');
  });

  // Gana la pista que aparece ANTES, no la primera de la lista: un monitor con HDMI es un
  // monitor, y una laptop con SSD dentro es una laptop.
  it('lo que el producto trae dentro no decide por él', () => {
    expect(prop('MONITOR DELL 22´´ P2219HD – HDMI y VGA')).toBe('Monitores');
    expect(prop('Laptop HP con disco SSD de 256GB')).toBe('Laptops');
    expect(prop('CPU Dell con monitor incluido')).toBe('CPU');
  });

  // Un equipo usado se anuncia por su modelo y no dice "laptop" en ninguna parte. Sin las
  // líneas conocidas, la pista que ganaba era "ssd" y la laptop acababa en Discos.
  it('las líneas que son siempre portátiles se reconocen', () => {
    expect(prop('Dell Latitude 5320 i5 11va Gen – 16GB 256GB SSD W11')).toBe('Laptops');
    expect(prop('Dell Latitude 3190')).toBe('Laptops');
    expect(prop('HP ProBook X360')).toBe('Laptops');
    expect(prop('Lenovo ThinkPad T480')).toBe('Laptops');
  });

  // "COMBO DELL TECLADO Y MOUSE" acababa en Mouse porque esa pista aparecía antes. Cómo se
  // vende un paquete es decisión del dueño, no algo que se deduzca.
  it('lo que es varias cosas a la vez no se clasifica solo', () => {
    expect(prop('COMBO DELL TECLADO Y MOUSE INALÁMBRICO')).toBe('');
    expect(prop('Kit de teclado y mouse gamer')).toBe('');
    expect(prop('Pack 3 cables HDMI')).toBe('');
  });

  // Marcas que llevan dentro una pista. Sin frontera de palabra, "Redragon" caería en Redes.
  it('una marca que contiene una pista no la dispara', () => {
    expect(prop('Teclado Redragon K552')).toBe('');        // "red" dentro de Redragon
    expect(prop('Carcasa protectora')).toBe('');           // "case" dentro de carcasa
  });

  // "Fan Cooler Havit – Laptops de 14 a 17" es un ventilador PARA laptops, y acababa en
  // Laptops. Lo que viene detrás de "para" dice con qué funciona, no lo que es.
  it('lo que va detrás de «para» es compatibilidad, no identidad', () => {
    expect(prop('Fan Cooler Havit HV-F2083 – Laptops de 14" a 17"')).toBe('');
    expect(prop('Carcasa protectora para tablet')).toBe('');
    expect(prop('Maletín para laptop de 15 pulgadas')).toBe('');
    expect(prop('Tinta compatible con impresora Epson')).toBe('');
    // Pero el producto que SÍ es eso sigue clasificándose.
    expect(prop('Tablet Samsung Galaxy Tab A9')).toBe('Tablets');
    expect(prop('Cargador para laptop Dell plug ancho')).toBe('Cargadores');
  });
});

describe('cuándo se calla, que es la mitad del trabajo', () => {
  // Los audífonos y los teclados de esta tienda viven en "Accesorios", que es un cajón de
  // sastre: otra tienda los pone en su propia categoría. Deducirlo sería adivinar.
  it('no manda a Accesorios lo que no sabe clasificar', () => {
    expect(prop('Headset Gamer Fantech HQ53 – Negro')).toBe('');
    expect(prop('Power Bank Agiler 20,000 mAh')).toBe('');
    expect(prop('HUB Havit HB41 USB-C')).toBe('');
    expect(prop('FUENTES 12.2')).toBe('Cargadores');  // "fuente" sí es una pista de cargador
  });

  it('sin categorías propias no hay nada que proponer', () => {
    expect(categoriaPropuesta('Laptop Dell', '', [])).toBe('');
    expect(categoriaPropuesta('Laptop Dell', '', null)).toBe('');
  });

  it('un nombre vacío o ilegible no inventa', () => {
    expect(prop('')).toBe('');
    expect(prop('   ')).toBe('');
    expect(prop('XJ-4471-B')).toBe('');
    expect(categoriaPropuesta(null, null, CATS)).toBe('');
  });

  // Si dos categorías empiezan igual no hay forma de saber cuál quería el dueño.
  it('dos categorías que empiezan igual se anulan', () => {
    expect(categoriaPropuesta('CABLE HDMI', '', ['Cables', 'Cables de red'])).toBe('');
    // "Cascos" no empieza por "case", así que esa no colisiona y sí se resuelve.
    expect(categoriaPropuesta('Case Gaming XCON', '', ['Cases', 'Cascos'])).toBe('Cases');
  });
});

describe('la categoría que manda el suplidor', () => {
  it('si se llama igual que una propia, gana sobre el nombre', () => {
    // El nombre diría Discos; el suplidor dice Laptops y el suplidor es quien vende el equipo.
    expect(prop('SSD interno para equipo', 'Laptops')).toBe('Laptops');
    expect(origenDeLaPropuesta('SSD interno', 'Laptops', CATS)).toBe('suplidor');
  });

  it('el nombre va antes que una categoría del suplidor que haya que interpretar', () => {
    // "Computadoras" no es ninguna categoría de aquí; el nombre sí dice que es un mouse.
    expect(prop('Mouse Logitech M170', 'Computadoras')).toBe('Mouse');
    expect(origenDeLaPropuesta('Mouse Logitech M170', 'Computadoras', CATS)).toBe('nombre');
  });

  it('cuando el nombre no dice nada, se interpreta la del suplidor', () => {
    expect(prop('XJ-4471-B', 'Laptops y Notebooks')).toBe('Laptops');
    expect(origenDeLaPropuesta('XJ-4471-B', 'Laptops y Notebooks', CATS)).toBe('suplidor');
  });

  it('sin propuesta no hay origen', () => {
    expect(origenDeLaPropuesta('Power Bank', '', CATS)).toBe('');
  });
});

// No se ata a las categorías de esta tienda: las pistas apuntan a una palabra corriente y esa
// palabra se busca entre las que tenga la tienda que sea.
describe('otra tienda con otras categorías', () => {
  const OTRA = ['Teclados', 'Audífonos', 'Portátiles', 'Cámaras'];
  it('encuentra las suyas', () => {
    expect(categoriaPropuesta('Teclado Gamer K515S', '', OTRA)).toBe('Teclados');
    expect(categoriaPropuesta('Audífonos Bluetooth Havit', '', OTRA)).toBe('Audífonos');
    expect(categoriaPropuesta('Cámara web Logitech C920', '', OTRA)).toBe('Cámaras');
  });
  it('y se calla con las que no tiene', () => {
    expect(categoriaPropuesta('Laptop Dell Latitude', '', OTRA)).toBe('');
    expect(categoriaPropuesta('CABLE HDMI', '', OTRA)).toBe('');
  });
  // Acepta las dos formas en que el panel guarda una categoría.
  it('le da igual recibir objetos o cadenas', () => {
    expect(categoriaPropuesta('Mouse Dell', '', [{ name: 'Mouse', emoji: '🖱️' }])).toBe('Mouse');
  });
});

// Salió de ver el formulario funcionando: un power bank cuyo suplidor lo pone en "Energía
// portátil" acababa en Laptops. "Portátil" es un adjetivo antes que un sustantivo.
describe('los adjetivos no clasifican', () => {
  it('«portátil» no manda nada a Laptops', () => {
    expect(categoriaPropuesta('Power Bank Agiler 20,000 mAh USB-C', 'Energía portátil', CATS)).toBe('');
    expect(categoriaPropuesta('Bocina portátil Havit', '', CATS)).toBe('Bocina');
    expect(categoriaPropuesta('Disco duro portátil 1TB', '', CATS)).toBe('Discos');
  });
  it('pero las laptops de verdad se siguen reconociendo', () => {
    expect(categoriaPropuesta('Laptop HP ProBook 450 G9', 'Computadoras / Portátiles', CATS)).toBe('Laptops');
    expect(categoriaPropuesta('Notebook Lenovo IdeaPad 3', '', CATS)).toBe('Laptops');
  });
});
