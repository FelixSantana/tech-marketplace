import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const {
  limpiarCliente, crearCliente, actualizarCliente, coincide, buscarClientes,
  posiblesRepetidos, datosParaDocumento, MAX_NOMBRE,
  buscarPorTelefono, registrarDePedido, MAX_CLIENTES,
} = require('./clientes.cjs');

const LISTA = [
  { id: 'c1', nombre: 'Félix Santana', rnc: '131123456', telefono: '(809) 555-1234', correo: 'felix@ejemplo.do', direccion: 'Santiago' },
  { id: 'c2', nombre: 'Ferretería del Este SRL', rnc: '101998877', telefono: '8299990000', correo: '', direccion: 'La Romana' },
  { id: 'c3', nombre: 'Juan Pérez', rnc: '', telefono: '809-555-1234', correo: 'juan@ejemplo.do', direccion: '' },
];

describe('limpiarCliente', () => {
  it('deja los campos recortados y en su sitio', () => {
    expect(limpiarCliente({
      nombre: '  Félix   Santana  ', rnc: '1-31-12345-6', telefono: ' (809) 555-1234 ',
      correo: '  Felix@Ejemplo.DO ', direccion: ' Santiago ', nota: ' paga a 15 días ',
    })).toEqual({
      nombre: 'Félix Santana', rnc: '131123456', telefono: '(809) 555-1234',
      correo: 'felix@ejemplo.do', direccion: 'Santiago', nota: 'paga a 15 días',
    });
  });

  // Un registro sin nombre no se puede ni buscar ni leer en una lista: no se guarda.
  it('sin nombre no hay cliente', () => {
    for (const v of [{}, { nombre: '   ' }, { rnc: '131123456' }, null, undefined, 'ay']) {
      expect(limpiarCliente(v), JSON.stringify(v)).toBeNull();
    }
  });

  it('el RNC se guarda en dígitos, venga como venga', () => {
    expect(limpiarCliente({ nombre: 'X', rnc: '1-31-12345-6' }).rnc).toBe('131123456');
    expect(limpiarCliente({ nombre: 'X', rnc: 'RNC: 131123456' }).rnc).toBe('131123456');
    expect(limpiarCliente({ nombre: 'X', rnc: '' }).rnc).toBe('');
  });

  // Se conserva la forma en que lo escriben, que es como se lee en voz alta.
  it('el teléfono conserva su formato y pierde lo que no es un número', () => {
    expect(limpiarCliente({ nombre: 'X', telefono: '+1 (809) 555-1234 ext. 2' }).telefono).toBe('+1 (809) 555-1234 2');
    expect(limpiarCliente({ nombre: 'X', telefono: 'llámame' }).telefono).toBe('');
  });

  it('recorta lo que viene larguísimo', () => {
    expect(limpiarCliente({ nombre: 'x'.repeat(400) }).nombre).toHaveLength(MAX_NOMBRE);
  });
});

describe('crear y actualizar', () => {
  it('al crear se pone id y fechas', () => {
    const c = crearCliente({ nombre: 'Félix' });
    expect(c.id).toMatch(/^cli_/);
    expect(c.createdAt).toBe(c.updatedAt);
  });

  it('al editar se conservan el id y la fecha de alta', () => {
    const antes = { id: 'cli_1', nombre: 'Félix', rnc: '', telefono: '', correo: '', direccion: '', nota: '', createdAt: '2026-01-01T00:00:00.000Z', updatedAt: '2026-01-01T00:00:00.000Z' };
    const despues = actualizarCliente(antes, { nombre: 'Félix Santana', telefono: '8095551234' });
    expect(despues.id).toBe('cli_1');
    expect(despues.createdAt).toBe(antes.createdAt);
    expect(despues.updatedAt).not.toBe(antes.updatedAt);
    expect(despues.nombre).toBe('Félix Santana');
  });

  it('una edición que deja el nombre vacío no se aplica', () => {
    expect(actualizarCliente({ id: 'cli_1', createdAt: 'x' }, { nombre: '' })).toBeNull();
  });
});

describe('buscar', () => {
  // Nadie escribe la tilde con el cliente delante esperando.
  it('encuentra sin tildes y sin mayúsculas', () => {
    expect(buscarClientes(LISTA, 'felix').map((c) => c.id)).toEqual(['c1']);
    expect(buscarClientes(LISTA, 'FÉLIX').map((c) => c.id)).toEqual(['c1']);
    expect(buscarClientes(LISTA, 'ferreteria').map((c) => c.id)).toEqual(['c2']);
  });

  // Se teclea el número seguido y aparece el que está guardado con guiones.
  it('encuentra por teléfono aunque esté guardado con otro formato', () => {
    expect(buscarClientes(LISTA, '8095551234').map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(buscarClientes(LISTA, '555-1234').map((c) => c.id)).toEqual(['c1', 'c3']);
  });

  it('encuentra por RNC', () => {
    expect(buscarClientes(LISTA, '1-31-12345-6').map((c) => c.id)).toEqual(['c1']);
    expect(buscarClientes(LISTA, '101998877').map((c) => c.id)).toEqual(['c2']);
  });

  it('encuentra por correo y por dirección', () => {
    expect(buscarClientes(LISTA, 'juan@').map((c) => c.id)).toEqual(['c3']);
    expect(buscarClientes(LISTA, 'romana').map((c) => c.id)).toEqual(['c2']);
  });

  it('sin consulta están todos', () => {
    expect(buscarClientes(LISTA, '')).toHaveLength(3);
    expect(buscarClientes(LISTA, '   ')).toHaveLength(3);
  });

  // Dos dígitos sueltos dentro de una dirección no pueden sacar media lista.
  it('un número cortísimo no se trata como teléfono', () => {
    expect(coincide({ nombre: 'X', telefono: '8095551234' }, '55')).toBe(false);
  });

  it('aguanta una lista que no es una lista', () => {
    for (const v of [null, undefined, 'ay', {}]) expect(buscarClientes(v, 'x')).toEqual([]);
  });
});

describe('posiblesRepetidos', () => {
  it('avisa del mismo RNC, del mismo teléfono y del mismo nombre', () => {
    expect(posiblesRepetidos(LISTA, { nombre: 'Otro', rnc: '131123456' }).map((c) => c.id)).toEqual(['c1']);
    expect(posiblesRepetidos(LISTA, { nombre: 'Otro', telefono: '809 555 1234' }).map((c) => c.id)).toEqual(['c1', 'c3']);
    expect(posiblesRepetidos(LISTA, { nombre: 'felix santana' }).map((c) => c.id)).toEqual(['c1']);
  });

  it('no se avisa a sí mismo al editar', () => {
    expect(posiblesRepetidos(LISTA, { nombre: 'Félix Santana', rnc: '131123456' }, 'c1')).toEqual([]);
  });

  it('un cliente nuevo sin nada en común no levanta aviso', () => {
    expect(posiblesRepetidos(LISTA, { nombre: 'Nadie', telefono: '8091112222' })).toEqual([]);
  });

  it('sin nombre no hay nada que comparar', () => {
    expect(posiblesRepetidos(LISTA, { rnc: '131123456' })).toEqual([]);
  });
});

describe('datosParaDocumento', () => {
  // La copia es el punto: si el cliente se muda, la factura de hace un año tiene que seguir
  // diciendo la dirección a la que se entregó.
  it('copia los campos con los nombres que ya usan cotizaciones y facturas', () => {
    expect(datosParaDocumento(LISTA[0])).toEqual({
      cliente: 'Félix Santana',
      clienteDireccion: 'Santiago',
      clienteTelefono: '(809) 555-1234',
      clienteRnc: '131123456',
      clienteId: 'c1',
    });
  });

  it('sin cliente devuelve los campos vacíos, no undefined', () => {
    expect(datosParaDocumento(null)).toEqual({ cliente: '', clienteDireccion: '', clienteTelefono: '', clienteRnc: '' });
  });
});

describe('el cliente que llega con un pedido', () => {
  const agenda = () => ([
    { id: 'c1', nombre: 'Félix Santana', rnc: '', telefono: '(809) 555-1234', correo: '', direccion: '', nota: '', createdAt: 'x', updatedAt: 'x' },
  ]);

  it('reconoce el mismo número escrito de otra manera', () => {
    // La tienda guarda 18095551234, con el 1 de país que pone el formulario de WhatsApp; el
    // dueño escribió (809) 555-1234. Es el mismo cliente, y entrar dos veces sería el fallo.
    for (const tel of ['18095551234', '8095551234', '809-555-1234', '+1 (809) 555 1234']) {
      expect(buscarPorTelefono(agenda(), tel), tel).toMatchObject({ id: 'c1' });
    }
  });

  it('no confunde dos números distintos ni se agarra de un trozo corto', () => {
    expect(buscarPorTelefono(agenda(), '8295551234')).toBe(null);
    expect(buscarPorTelefono(agenda(), '1234')).toBe(null);
    expect(buscarPorTelefono(agenda(), '')).toBe(null);
    expect(buscarPorTelefono([], '8095551234')).toBe(null);
  });

  it('da de alta al que no estaba', () => {
    const { lista, cliente, creado } = registrarDePedido(agenda(), { nombre: 'Juana Mejía', telefono: '8291112233', direccion: 'La Vega' });
    expect(creado).toBe(true);
    expect(lista).toHaveLength(2);
    expect(cliente).toMatchObject({ nombre: 'Juana Mejía', direccion: 'La Vega' });
    expect(cliente.id).toMatch(/^cli_/);
  });

  // Lo importante del alta automática: al que ya existe NO se le pisa nada. Si el dueño le
  // corrigió el nombre a «Ferretería del Este SRL», un pedido nuevo no puede devolverlo a
  // «ferreteria este».
  it('al que ya existe no le pisa el nombre que el dueño corrigió', () => {
    const { lista, cliente, creado } = registrarDePedido(agenda(), { nombre: 'felix s', telefono: '18095551234', direccion: 'Santiago' });
    expect(creado).toBe(false);
    expect(lista).toHaveLength(1);
    expect(cliente.nombre).toBe('Félix Santana');
    // La dirección sí se rellena, porque no había ninguna: eso es ganar algo, no perderlo.
    expect(cliente.direccion).toBe('Santiago');
  });

  it('tampoco le pisa una dirección que ya tenía', () => {
    const previa = [{ ...agenda()[0], direccion: 'Calle Duarte 5' }];
    const { lista, cliente } = registrarDePedido(previa, { nombre: 'x', telefono: '8095551234', direccion: 'Otra calle' });
    expect(cliente.direccion).toBe('Calle Duarte 5');
    // Nada cambió, así que devuelve la MISMA lista: quien llama sabe que no hay que guardar.
    expect(lista).toBe(previa);
  });

  it('con la agenda llena no crea, pero tampoco falla', () => {
    const llena = Array.from({ length: MAX_CLIENTES }, (_, i) => ({ id: `c${i}`, nombre: `C${i}`, telefono: '', rnc: '', correo: '', direccion: '', nota: '' }));
    const { lista, cliente, creado } = registrarDePedido(llena, { nombre: 'Nuevo', telefono: '8091110000' });
    expect(creado).toBe(false);
    expect(cliente).toBe(null);
    expect(lista).toBe(llena);
  });

  it('un pedido sin nombre no crea una ficha en blanco', () => {
    const { cliente, creado } = registrarDePedido([], { nombre: '  ', telefono: '8091110000' });
    expect(creado).toBe(false);
    expect(cliente).toBe(null);
  });

  it('sin teléfono crea, porque no hay con qué compararlo', () => {
    const { lista, creado } = registrarDePedido(agenda(), { nombre: 'Sin teléfono', telefono: '' });
    expect(creado).toBe(true);
    expect(lista).toHaveLength(2);
  });
});
