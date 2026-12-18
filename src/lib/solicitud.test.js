import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { LIMITES, MINIMO_NECESITA, correoValido, limpiarSolicitud, faltaEnSolicitud, solicitudCompleta } from './solicitud';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/solicitud.cjs');

const buena = { nombre: 'Ana Pérez', telefono: '809 555 1234', necesita: 'Quince laptops para la oficina, i5 y 8GB' };

describe('limpiarSolicitud', () => {
  it('deja los campos en su sitio', () => {
    const s = limpiarSolicitud({ ...buena, empresa: 'Ferretería del Este', rnc: '1-31-12345-6', correo: 'ana@ejemplo.com', cantidad: '15', plazo: 'enero' });
    expect(s.nombre).toBe('Ana Pérez');
    expect(s.empresa).toBe('Ferretería del Este');
    expect(s.correo).toBe('ana@ejemplo.com');
    expect(s.cantidad).toBe('15');
    expect(s.plazo).toBe('enero');
  });

  // "809-555-1234" y "8095551234" son el mismo número: los guiones no pueden dar error.
  it('deja el teléfono en dígitos', () => {
    expect(limpiarSolicitud({ telefono: '(809) 555-1234' }).telefono).toBe('8095551234');
    expect(limpiarSolicitud({ telefono: '+1 809 555 1234' }).telefono).toBe('18095551234');
  });

  it('deja el RNC en dígitos', () => {
    expect(limpiarSolicitud({ rnc: '1-31-12345-6' }).rnc).toBe('131123456');
  });

  it('quita los espacios de los bordes', () => {
    expect(limpiarSolicitud({ nombre: '   Ana   ' }).nombre).toBe('Ana');
  });

  it('recorta cada campo a su tope', () => {
    const largo = 'x'.repeat(5000);
    const s = limpiarSolicitud({ nombre: largo, necesita: largo, empresa: largo, cantidad: largo, plazo: largo });
    expect(s.nombre).toHaveLength(LIMITES.nombre);
    expect(s.necesita).toHaveLength(LIMITES.necesita);
    expect(s.empresa).toHaveLength(LIMITES.empresa);
    expect(s.cantidad).toHaveLength(LIMITES.cantidad);
    expect(s.plazo).toHaveLength(LIMITES.plazo);
  });

  it('aguanta cualquier basura sin reventar', () => {
    for (const v of [null, undefined, {}, { nombre: 42 }, { telefono: {} }, { necesita: [] }]) {
      expect(() => limpiarSolicitud(v)).not.toThrow();
    }
  });

  // Un correo mal escrito se tira en vez de guardarse: la casilla del correo con un "no tengo"
  // dentro es peor que vacía, porque la agenda la da por rellenada.
  it('descarta un correo que no lo es', () => {
    expect(limpiarSolicitud({ correo: 'no tengo' }).correo).toBe('');
    expect(limpiarSolicitud({ correo: 'ana@' }).correo).toBe('');
    expect(limpiarSolicitud({ correo: 'ana@ejemplo.com' }).correo).toBe('ana@ejemplo.com');
  });
});

describe('correoValido', () => {
  it('acepta lo que parece un correo', () => {
    for (const v of ['a@b.co', 'ana.perez@empresa.com.do', 'x+y@z.net']) expect(correoValido(v)).toBe(true);
  });
  it('rechaza lo que no', () => {
    for (const v of ['', 'ana', 'ana@', '@ejemplo.com', 'ana@ejemplo', 'a b@c.com', null]) expect(correoValido(v)).toBe(false);
  });
});

describe('faltaEnSolicitud', () => {
  it('no se queja de una solicitud completa', () => {
    expect(faltaEnSolicitud(buena)).toBeNull();
    expect(solicitudCompleta(buena)).toBe(true);
  });

  // Se señala un campo cada vez, en el orden del formulario: soltarle la lista entera de
  // reproches a alguien que acaba de empezar a escribir es la forma de que cierre la pestaña.
  it('señala el nombre primero', () => {
    expect(faltaEnSolicitud({ ...buena, nombre: '' }).campo).toBe('nombre');
    expect(faltaEnSolicitud({ ...buena, nombre: 'A' }).campo).toBe('nombre');
  });

  it('luego el teléfono', () => {
    expect(faltaEnSolicitud({ ...buena, telefono: '' }).campo).toBe('telefono');
    expect(faltaEnSolicitud({ ...buena, telefono: '809' }).campo).toBe('telefono');
  });

  it('y luego lo que necesita', () => {
    expect(faltaEnSolicitud({ ...buena, necesita: '' }).campo).toBe('necesita');
    expect(faltaEnSolicitud({ ...buena, necesita: 'hola' }).campo).toBe('necesita');
    expect(faltaEnSolicitud({ ...buena, necesita: 'x'.repeat(MINIMO_NECESITA) })).toBeNull();
  });

  it('cada queja trae un mensaje para enseñar', () => {
    for (const campo of ['nombre', 'telefono', 'necesita']) {
      const falta = faltaEnSolicitud({ ...buena, [campo]: '' });
      expect(falta.mensaje.length).toBeGreaterThan(10);
    }
  });

  it('un teléfono con guiones vale', () => {
    expect(faltaEnSolicitud({ ...buena, telefono: '809-555-1234' })).toBeNull();
  });
});

// LA PRUEBA QUE DE VERDAD IMPORTA DE ESTE ARCHIVO.
//
// Las reglas viven dos veces: aquí para que el formulario avise sin gastar un viaje, y en
// api/_lib/solicitud.cjs porque cualquiera puede mandar un POST a mano. Si las dos se separan,
// el formulario deja pasar algo que el servidor rechaza —y el cliente ve un error que no sabe
// arreglar— o al revés, que es peor.
describe('las dos copias de las reglas no se separan', () => {
  it('tienen los mismos topes', () => {
    expect(servidor.LIMITES).toEqual(LIMITES);
    expect(servidor.MINIMO_NECESITA).toBe(MINIMO_NECESITA);
  });

  it('limpian igual', () => {
    const casos = [
      buena,
      { ...buena, telefono: '(809) 555-1234', rnc: '1-31-12345-6' },
      { ...buena, correo: 'no tengo' },
      { ...buena, correo: 'ANA@ejemplo.com' },
      { nombre: 'x'.repeat(500), necesita: 'y'.repeat(900), empresa: 'z'.repeat(300) },
      {}, null, undefined,
      { nombre: '  espacios  ', necesita: '  y más  ' },
    ];
    for (const caso of casos) {
      expect(servidor.limpiarSolicitud(caso)).toEqual(limpiarSolicitud(caso));
    }
  });

  it('se quejan de lo mismo', () => {
    const casos = [
      buena,
      { ...buena, nombre: '' }, { ...buena, nombre: 'A' },
      { ...buena, telefono: '' }, { ...buena, telefono: '809' }, { ...buena, telefono: '809-555-1234' },
      { ...buena, necesita: '' }, { ...buena, necesita: 'corto' },
      {}, null,
    ];
    for (const caso of casos) {
      expect(servidor.faltaEnSolicitud(caso)).toEqual(faltaEnSolicitud(caso));
      expect(servidor.solicitudCompleta(caso)).toBe(solicitudCompleta(caso));
    }
  });

  it('juzgan igual los correos', () => {
    for (const v of ['a@b.co', 'ana', '', 'ana@', 'a b@c.com', 'x+y@z.net', null]) {
      expect(servidor.correoValido(v)).toBe(correoValido(v));
    }
  });
});
