import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { cotizacionDeSolicitud, clienteDeSolicitud, notaDeSolicitud, lineaDeSolicitud, limpiarSolicitud, LIMITES } = require('./solicitud.cjs');
const { MAX_NOTA, MAX_DESCRIPCION, crearCotizacion, camposDelCuerpo, ESTADOS } = require('./cotizaciones.cjs');

// Lo que el cliente escribe tiene que llegar entero al panel. Esta parte solo vive en el
// servidor —el navegador no convierte nada—, así que no tiene copia espejo.

const solicitud = {
  nombre: 'Ana Pérez',
  telefono: '809-555-1234',
  empresa: 'Ferretería del Este',
  rnc: '1-31-12345-6',
  correo: 'ana@ejemplo.com',
  necesita: 'Quince laptops para la oficina, i5 de octava en adelante, 8GB de RAM y disco sólido.',
  cantidad: 'entre 10 y 20',
  plazo: 'primera semana de enero',
};

describe('la nota que ve el dueño', () => {
  it('lleva entero lo que el cliente escribió', () => {
    expect(notaDeSolicitud(limpiarSolicitud(solicitud))).toContain(solicitud.necesita);
  });

  it('lleva los datos de al lado', () => {
    const nota = notaDeSolicitud(limpiarSolicitud(solicitud));
    expect(nota).toContain('entre 10 y 20');
    expect(nota).toContain('primera semana de enero');
    expect(nota).toContain('Ferretería del Este');
    expect(nota).toContain('ana@ejemplo.com');
  });

  it('se calla lo que no se dijo', () => {
    const nota = notaDeSolicitud(limpiarSolicitud({ ...solicitud, cantidad: '', plazo: '', empresa: '', correo: '' }));
    expect(nota).not.toContain('Cantidad:');
    expect(nota).not.toContain('Para cuándo:');
    expect(nota).not.toContain('Empresa:');
    expect(nota).not.toContain('Correo:');
  });

  it('dice de dónde salió, que dentro de seis meses no se recuerda', () => {
    expect(notaDeSolicitud(limpiarSolicitud(solicitud))).toContain('Solicitud recibida desde la tienda');
  });

  // LO QUE ESTO VIGILA: que los topes de los campos sigan cabiendo en la nota. Si alguien sube
  // LIMITES.necesita sin mirar, el texto del cliente se recorta en silencio justo en la frase
  // donde explica lo que quiere, y nadie se entera nunca.
  it('lo más largo posible cabe sin recortarse', () => {
    const alTope = {
      nombre: 'n'.repeat(LIMITES.nombre),
      telefono: '8'.repeat(LIMITES.telefono),
      necesita: 'q'.repeat(LIMITES.necesita),
      cantidad: 'c'.repeat(LIMITES.cantidad),
      plazo: 'p'.repeat(LIMITES.plazo),
      empresa: 'e'.repeat(LIMITES.empresa),
      correo: `${'a'.repeat(LIMITES.correo - 12)}@ejemplo.com`,
    };
    const nota = notaDeSolicitud(limpiarSolicitud(alTope));
    expect(nota.length).toBeLessThanOrEqual(MAX_NOTA);
    expect(nota).toContain('q'.repeat(LIMITES.necesita));
  });
});

describe('el renglón con el que nace', () => {
  it('describe lo que pidió', () => {
    expect(lineaDeSolicitud(limpiarSolicitud(solicitud)).descripcion).toContain('Quince laptops');
  });

  // El precio es 0 porque todavía no lo ha puesto nadie. Poner cualquier otra cosa sería
  // inventarse una cifra que el cliente podría llegar a ver.
  it('no se inventa un precio', () => {
    expect(lineaDeSolicitud(limpiarSolicitud(solicitud)).precio).toBe(0);
  });

  it('respeta el tope de la descripción y avisa de que se cortó', () => {
    const linea = lineaDeSolicitud(limpiarSolicitud({ ...solicitud, necesita: 'z'.repeat(400) }));
    expect(linea.descripcion.length).toBeLessThanOrEqual(MAX_DESCRIPCION);
    expect(linea.descripcion.endsWith('…')).toBe(true);
  });

  it('no corta lo que ya cabe', () => {
    const linea = lineaDeSolicitud(limpiarSolicitud({ ...solicitud, necesita: 'Dos monitores' }));
    expect(linea.descripcion).toBe('Dos monitores');
  });

  // El renglón solo admite un número, así que "entre 10 y 20" se perdería. Va en el detalle.
  it('guarda la cantidad tal como la escribió', () => {
    expect(lineaDeSolicitud(limpiarSolicitud(solicitud)).detalle).toContain('entre 10 y 20');
  });
});

describe('la cotización que se crea', () => {
  const cot = cotizacionDeSolicitud(solicitud);

  it('nace en estado solicitada, que no es un borrador del dueño', () => {
    expect(cot.estado).toBe('solicitada');
    expect(ESTADOS).toContain('solicitada');
  });

  it('va dirigida a quien la pidió, con su empresa', () => {
    expect(cot.cliente).toBe('Ana Pérez · Ferretería del Este');
  });

  it('sin empresa va solo el nombre', () => {
    expect(cotizacionDeSolicitud({ ...solicitud, empresa: '' }).cliente).toBe('Ana Pérez');
  });

  it('se queda con el teléfono y el RNC en limpio', () => {
    expect(cot.clienteTelefono).toBe('8095551234');
    expect(cot.clienteRnc).toBe('131123456');
  });

  it('trae un renglón, no cero', () => {
    expect(cot.lineas).toHaveLength(1);
  });

  // La comprobación de verdad: que lo que sale de aquí sobreviva al validador de cotizaciones.
  // camposDelCuerpo recorta, descarta y recalcula; si algo de esto no le gustara, la solicitud
  // llegaría al panel sin renglones o sin estado y nadie lo vería hasta que pasara de verdad.
  it('sobrevive entera al validador de cotizaciones', () => {
    const guardada = crearCotizacion(cot, []);
    expect(guardada.estado).toBe('solicitada');
    expect(guardada.cliente).toBe('Ana Pérez · Ferretería del Este');
    expect(guardada.lineas).toHaveLength(1);
    expect(guardada.lineas[0].descripcion).toContain('Quince laptops');
    expect(guardada.nota).toContain('Quince laptops');
    expect(guardada.total).toBe(0);
    expect(guardada.id).toMatch(/^cot_/);
    expect(guardada.numero).toBe(1);
  });

  it('el validador acepta el estado solicitada y no lo cambia por borrador', () => {
    expect(camposDelCuerpo({ estado: 'solicitada', lineas: [{ descripcion: 'x' }] }).estado).toBe('solicitada');
  });
});

describe('el alta en la agenda', () => {
  it('usa los nombres que espera la agenda, no los del pedido', () => {
    const c = clienteDeSolicitud(solicitud);
    expect(c.nombre).toBe('Ana Pérez');
    expect(c.telefono).toBe('8095551234');
    expect(c.correo).toBe('ana@ejemplo.com');
    expect(c.customerName).toBeUndefined();
    expect(c.phone).toBeUndefined();
  });

  it('no manda un correo inventado', () => {
    expect(clienteDeSolicitud({ ...solicitud, correo: 'no tengo' }).correo).toBe('');
  });
});
