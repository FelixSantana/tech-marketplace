import { describe, it, expect } from 'vitest';
import { createRequire } from 'node:module';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const require = createRequire(import.meta.url);
const claves = require('./claves.cjs');

describe('el prefijo de las claves', () => {
  it('por defecto es el de siempre', () => {
    // Si esto cambia, la tienda que ya está funcionando arranca vacía y su catálogo se queda
    // guardado bajo un nombre que ya nadie lee. No es una preferencia: es sus datos.
    expect(claves.POR_DEFECTO).toBe('synaptic_');
    expect(claves.prefijoDe({})).toBe('synaptic_');
    expect(claves.prefijoDe(undefined)).toBe('synaptic_');
  });

  it('se puede cambiar por tienda', () => {
    expect(claves.prefijoDe({ TIENDA_PREFIJO: 'acme_' })).toBe('acme_');
    expect(claves.prefijoDe({ TIENDA_PREFIJO: '  acme_  ' })).toBe('acme_');
  });

  it('no acepta un prefijo que rompería la clave', () => {
    // Los dos puntos ya significan algo en una clave de Redis, un espacio hace ilegible el
    // panel y un prefijo vacío mezcla la tienda con lo que haya en esa base.
    for (const malo of ['', '   ', 'a b', 'a:b', 'a/b', 'a-b', '{tienda}', 'á', 'x'.repeat(25)]) {
      expect(claves.prefijoValido(malo)).toBe('');
      expect(claves.prefijoDe({ TIENDA_PREFIJO: malo })).toBe('synaptic_');
    }
  });

  it('todas las claves llevan el prefijo', () => {
    const nombres = ['AUTH_KEY', 'CATALOG_KEY', 'BACKUP_KEY', 'ORDERS_KEY', 'RESERVED_KEY', 'COTIZACIONES_KEY', 'FACTURAS_KEY', 'METRICAS_KEY', 'SUBS_KEY'];
    for (const n of nombres) {
      expect(claves[n], n).toMatch(/^synaptic_/);
    }
    // Y no se repiten: dos claves iguales serían dos cosas pisándose en el mismo sitio.
    const valores = nombres.map((n) => claves[n]);
    expect(new Set(valores).size).toBe(valores.length);
  });

  it('los contadores que caducan llevan dentro de quién y de cuándo son', () => {
    expect(claves.claveDeIntentos('1.2.3.4')).toBe('synaptic_login_rate:1.2.3.4');
    expect(claves.claveDePedidos('1.2.3.4', 99)).toBe('synaptic_order_rate:1.2.3.4:99');
    expect(claves.claveDeEventos('1.2.3.4', 99)).toBe('synaptic_evento_rate:1.2.3.4:99');
  });
});

// La razón de que este archivo exista es que el nombre de UNA tienda no esté escrito dentro del
// código de la plantilla. Si vuelve a aparecer suelto en cualquier otro sitio, el prefijo deja
// de servir para nada sin que nadie se entere: esa clave se queda apuntando a Synaptic.
describe('nadie más escribe el prefijo a mano', () => {
  const raiz = fileURLToPath(new URL('..', import.meta.url));

  const archivos = [];
  const anda = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = join(dir, e.name);
      if (e.isDirectory()) anda(ruta);
      else if (/\.(cjs|mjs|js)$/.test(e.name) && !e.name.includes('.test.')) archivos.push(ruta);
    }
  };
  anda(raiz);

  it('solo claves.cjs lo menciona', () => {
    const culpables = archivos
      .filter((f) => !f.endsWith('claves.cjs'))
      .filter((f) => readFileSync(f, 'utf8').includes('synaptic_'))
      .map((f) => f.slice(raiz.length));
    expect(culpables).toEqual([]);
  });
});
