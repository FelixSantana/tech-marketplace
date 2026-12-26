import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { textoDeDevolucion } from './politicas';

const con = (devoluciones) => textoDeDevolucion({ devoluciones });

// La política se le declaraba a Google —30 días, gratis, en tienda— y no aparecía en ningún
// sitio de la tienda. Esta función es la que la dice, y sale de los mismos ajustes que el
// schema: si alguna vez dejan de coincidir es que alguien escribió una de las dos a mano.
describe('la política de devolución escrita para una persona', () => {
  it('dice el plazo, dónde y quién paga', () => {
    expect(con({ configurado: true, acepta: true, dias: 30, quienPaga: 'tienda', donde: 'tienda' })).toEqual({
      resumen: 'Devoluciones hasta 30 días después de la compra.',
      detalle: 'La devolución se hace en la tienda y no te cuesta nada.',
    });
  });

  it('las cuatro combinaciones de dónde y quién paga', () => {
    const d = (quienPaga, donde) => con({ configurado: true, acepta: true, dias: 7, quienPaga, donde }).detalle;
    expect(d('tienda', 'tienda')).toContain('en la tienda y no te cuesta nada');
    expect(d('cliente', 'tienda')).toContain('en la tienda y el envío corre por tu cuenta');
    expect(d('tienda', 'correo')).toContain('por correo y nosotros pagamos el envío');
    expect(d('cliente', 'correo')).toContain('por correo y el envío corre por tu cuenta');
  });

  it('un solo día se dice en singular', () => {
    expect(con({ configurado: true, acepta: true, dias: 1, quienPaga: 'tienda', donde: 'tienda' }).resumen)
      .toBe('Devoluciones hasta 1 día después de la compra.');
  });

  it('quien no las acepta lo dice, que también es una política', () => {
    expect(con({ configurado: true, acepta: false })).toEqual({ resumen: 'No se aceptan devoluciones.', detalle: '' });
  });

  // Lo mismo que hace el schema: a medias no se publica. Prometer "devoluciones" sin plazo no
  // es una promesa, es una frase.
  it('sin configurar o sin plazo no se dice nada', () => {
    expect(con({ configurado: false, acepta: true, dias: 30 })).toBeNull();
    expect(con({ configurado: true, acepta: true })).toBeNull();
    expect(con({ configurado: true, acepta: true, dias: 0 })).toBeNull();
    expect(textoDeDevolucion({})).toBeNull();
    expect(textoDeDevolucion(null)).toBeNull();
  });
});

// LA PRUEBA QUE IMPIDE QUE VUELVA A PASAR.
//
// El fallo no era que faltara la frase: era que a Google se le decía una cosa y al cliente no
// se le decía ninguna. Google exige que los datos estructurados coincidan con lo que se ve, y
// el cliente que duda si puede devolver algo necesita la respuesta en la página.
//
// Aquí se comparan las dos salidas sobre los mismos ajustes, campo por campo. Si alguien
// cambia una y no la otra, esto se cae.
describe('lo que lee el cliente y lo que lee Google no pueden contradecirse', () => {
  const require_ = createRequire(import.meta.url);
  const { devolucionSchema } = require_('../../api/_lib/politicas.cjs');

  const casos = [];
  for (const dias of [1, 7, 30, 365]) {
    for (const quienPaga of ['tienda', 'cliente']) {
      for (const donde of ['tienda', 'correo']) {
        casos.push({ negocio: { pais: 'DO' }, devoluciones: { configurado: true, acepta: true, dias, quienPaga, donde } });
      }
    }
  }

  it('el plazo, el método y el costo dicen lo mismo en los 16 casos', () => {
    for (const s of casos) {
      const texto = textoDeDevolucion(s);
      const schema = devolucionSchema(s);
      const { dias, quienPaga, donde } = s.devoluciones;
      const etiqueta = `${dias}d ${quienPaga} ${donde}`;

      expect(schema.merchantReturnDays, etiqueta).toBe(dias);
      expect(texto.resumen, etiqueta).toContain(String(dias));

      const porCorreo = schema.returnMethod.endsWith('ReturnByMail');
      expect(porCorreo, etiqueta).toBe(donde === 'correo');
      expect(texto.detalle.includes('por correo'), etiqueta).toBe(porCorreo);
      expect(texto.detalle.includes('en la tienda'), etiqueta).toBe(!porCorreo);

      const gratisParaElCliente = schema.returnFees.endsWith('FreeReturn');
      expect(gratisParaElCliente, etiqueta).toBe(quienPaga === 'tienda');
      expect(texto.detalle.includes('corre por tu cuenta'), etiqueta).toBe(!gratisParaElCliente);
    }
  });

  it('cuando uno se calla, el otro también', () => {
    for (const s of [
      { negocio: { pais: 'DO' }, devoluciones: { configurado: false, acepta: true, dias: 30 } },
      { negocio: { pais: 'DO' }, devoluciones: { configurado: true, acepta: true } },
      { negocio: { pais: 'DO' } },
    ]) {
      expect(textoDeDevolucion(s), JSON.stringify(s)).toBeNull();
      expect(devolucionSchema(s), JSON.stringify(s)).toBeNull();
    }
  });

  it('quien no acepta devoluciones lo dice en los dos sitios', () => {
    const s = { negocio: { pais: 'DO' }, devoluciones: { configurado: true, acepta: false } };
    expect(textoDeDevolucion(s).resumen).toBe('No se aceptan devoluciones.');
    expect(devolucionSchema(s).returnPolicyCategory).toContain('MerchantReturnNotPermitted');
  });
});
