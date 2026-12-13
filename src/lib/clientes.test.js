import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { limpiarCliente, buscarClientes, posiblesRepetidos, datosParaDocumento, rncVisible, resumenDeCliente, clienteNuevo, MAX_CLIENTES } from './clientes';

const require = createRequire(import.meta.url);
const servidor = require('../../api/_lib/clientes.cjs');

const LISTA = [
  { id: 'c1', nombre: 'Félix Santana', rnc: '131123456', telefono: '(809) 555-1234', correo: 'felix@ejemplo.do', direccion: 'Santiago', nota: '' },
  { id: 'c2', nombre: 'Ferretería del Este SRL', rnc: '101998877', telefono: '8299990000', correo: '', direccion: 'La Romana', nota: '' },
];

// Los dos lados tienen que decir lo mismo. Si uno recorta el RNC y el otro no, el panel enseña
// un cliente y el documento guarda otro.
describe('el navegador y el servidor no se separan', () => {
  it('coinciden en el tope de clientes', () => {
    expect(MAX_CLIENTES).toBe(servidor.MAX_CLIENTES);
  });

  it('limpian igual, incluso lo que llega roto', () => {
    const casos = [
      { nombre: '  Félix   Santana ', rnc: '1-31-12345-6', telefono: '+1 (809) 555-1234 ext. 2', correo: ' A@B.DO ', direccion: ' x ', nota: ' y ' },
      { nombre: 'X' },
      { nombre: 'x'.repeat(500), rnc: '9'.repeat(80) },
      { nombre: '   ' },
      {},
      null,
    ];
    for (const c of casos) expect(limpiarCliente(c), JSON.stringify(c)).toEqual(servidor.limpiarCliente(c));
  });

  it('buscan igual', () => {
    for (const q of ['felix', 'FÉLIX', '8095551234', '555-1234', '131123456', 'romana', '', '  ', '55']) {
      expect(buscarClientes(LISTA, q).map((c) => c.id), q).toEqual(servidor.buscarClientes(LISTA, q).map((c) => c.id));
    }
  });

  it('avisan de los mismos repetidos', () => {
    for (const c of [{ nombre: 'Otro', rnc: '131123456' }, { nombre: 'felix santana' }, { nombre: 'Nadie' }]) {
      expect(posiblesRepetidos(LISTA, c).map((x) => x.id), JSON.stringify(c)).toEqual(servidor.posiblesRepetidos(LISTA, c).map((x) => x.id));
    }
  });

  it('copian al documento los mismos campos', () => {
    for (const c of [LISTA[0], LISTA[1], null, { nombre: 'Suelto' }]) {
      expect(datosParaDocumento(c), JSON.stringify(c)).toEqual(servidor.datosParaDocumento(c));
    }
  });
});

describe('rncVisible', () => {
  it('pone los guiones donde van', () => {
    expect(rncVisible('131123456')).toBe('1-31-12345-6');
    expect(rncVisible('00112345678')).toBe('001-1234567-8');
  });

  it('lo que no tiene largo de RNC se deja en dígitos', () => {
    expect(rncVisible('12345')).toBe('12345');
    expect(rncVisible('')).toBe('');
    expect(rncVisible(null)).toBe('');
  });
});

describe('resumenDeCliente', () => {
  it('junta lo que hay y se salta lo que falta', () => {
    expect(resumenDeCliente(LISTA[0])).toBe('RNC 1-31-12345-6 · (809) 555-1234 · felix@ejemplo.do · Santiago');
    expect(resumenDeCliente({ nombre: 'X', telefono: '8091112222' })).toBe('8091112222');
    expect(resumenDeCliente({ nombre: 'X' })).toBe('');
  });
});

describe('clienteNuevo', () => {
  it('nace con todos los campos en blanco, no con undefined', () => {
    expect(clienteNuevo()).toEqual({ nombre: '', rnc: '', telefono: '', correo: '', direccion: '', nota: '' });
  });
});
