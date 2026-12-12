import { describe, it, expect } from 'vitest';
import { mensajeDeFallo } from './errorApi.js';

const r = (status) => ({ status });
const POR_DEFECTO = 'No se pudo hacer la cosa.';

describe('mensajeDeFallo', () => {
  it('el 401 se explica, que es el fallo más frecuente y el más fácil de arreglar', () => {
    expect(mensajeDeFallo(r(401), {}, POR_DEFECTO)).toMatch(/sesión caducó/i);
  });

  it('un 401 no se deja tapar por el mensaje del servidor', () => {
    // El token caducado es la causa de casi todos, y el cuerpo de un 401 rara vez lo explica
    // mejor que nosotros.
    expect(mensajeDeFallo(r(401), { message: 'Unauthorized' }, POR_DEFECTO)).toMatch(/sesión caducó/i);
  });

  it('avisa de la base sin conectar y del admin sin configurar', () => {
    expect(mensajeDeFallo(r(400), { error: 'DB_NOT_CONNECTED' }, POR_DEFECTO)).toMatch(/base de datos/i);
    expect(mensajeDeFallo(r(400), { error: 'ADMIN_NOT_CONFIGURED' }, POR_DEFECTO)).toMatch(/administrador/i);
  });

  // La razón de ser del orden actual: el importador devuelve un 502 que EXPLICA que el suplidor
  // nos bloquea. El genérico de 5xx decía "inténtalo de nuevo en un momento", que es el consejo
  // contrario al bueno porque reintentar no lo arregla.
  it('un mensaje escrito por el servidor gana al genérico de 5xx', () => {
    const d = { error: 'SUPLIDOR_NIEGA', message: 'Data Import está bloqueando las peticiones automáticas.' };
    expect(mensajeDeFallo(r(502), d, POR_DEFECTO)).toBe(d.message);
  });

  it('un mensaje escrito por el servidor gana también al genérico de 429', () => {
    expect(mensajeDeFallo(r(429), { message: 'Espera dos minutos y prueba otra vez.' }, POR_DEFECTO))
      .toBe('Espera dos minutos y prueba otra vez.');
  });

  it('un 5xx pelado sigue saliendo con el texto genérico', () => {
    expect(mensajeDeFallo(r(500), {}, POR_DEFECTO)).toMatch(/servidor falló/i);
    expect(mensajeDeFallo(r(503), { error: 'BOOM' }, POR_DEFECTO)).toMatch(/servidor falló/i);
  });

  it('un 429 pelado sigue diciendo que espere', () => {
    expect(mensajeDeFallo(r(429), {}, POR_DEFECTO)).toMatch(/demasiadas peticiones/i);
  });

  it('un mensaje vacío o en blanco no cuenta como mensaje', () => {
    expect(mensajeDeFallo(r(500), { message: '' }, POR_DEFECTO)).toMatch(/servidor falló/i);
    expect(mensajeDeFallo(r(500), { message: '   ' }, POR_DEFECTO)).toMatch(/servidor falló/i);
    expect(mensajeDeFallo(r(500), { message: 42 }, POR_DEFECTO)).toMatch(/servidor falló/i);
  });

  it('en un 4xx corriente manda el mensaje, luego el código, luego el de reserva', () => {
    expect(mensajeDeFallo(r(400), { message: 'Falta el nombre.' }, POR_DEFECTO)).toBe('Falta el nombre.');
    expect(mensajeDeFallo(r(400), { error: 'RARO' }, POR_DEFECTO)).toBe('RARO');
    expect(mensajeDeFallo(r(400), {}, POR_DEFECTO)).toBe(POR_DEFECTO);
  });

  it('aguanta que no llegue ni respuesta ni datos', () => {
    expect(mensajeDeFallo(null, null, POR_DEFECTO)).toBe(POR_DEFECTO);
    expect(mensajeDeFallo(undefined, undefined, POR_DEFECTO)).toBe(POR_DEFECTO);
  });
});
