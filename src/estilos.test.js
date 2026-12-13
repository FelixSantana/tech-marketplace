import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const css = readFileSync(new URL('./styles.css', import.meta.url), 'utf8');

// La regla que da aspecto a los campos de formulario enumeraba los tipos de input: text, number,
// tel y password. Cualquier otro salia con la pinta cruda del navegador —un recuadro blanco y
// pequeño en medio de un formulario oscuro— y nadie se enteraba hasta verlo. Paso con type=email,
// el correo de contacto del negocio en Ajustes. Ahora se estilan por exclusion, asi que un tipo
// nuevo queda cubierto solo.
//
// Los correos del login y del alta de cuenta van dentro de .input-with-icon, que dibuja el borde
// y el fondo en el contenedor a proposito: esos no estaban rotos. El vencimiento de un cupon
// tampoco, porque .cupon-row input ya era generica.
describe('el aspecto de los campos de formulario', () => {
  const regla = css.match(/\.field input[^{]*\{[^}]*\}/);

  it('existe la regla que los estiliza', () => {
    expect(regla).not.toBeNull();
  });

  it('no enumera tipos de input', () => {
    expect(regla[0]).not.toMatch(/\.field input\[type=/);
    expect(regla[0]).toContain(':not(');
  });

  it('solo excluye los que deben conservar su aspecto nativo', () => {
    const excluidos = [...regla[0].matchAll(/\[type=([a-z]+)\]/g)].map((m) => m[1]).sort();
    expect(excluidos).toEqual(['button', 'checkbox', 'color', 'file', 'radio', 'range', 'submit']);
  });

  // Los tipos que el panel usa de verdad tienen que caer dentro de la regla, no fuera.
  it('cubre todos los tipos de texto que usa el panel', () => {
    const usados = new Set();
    const anda = (dir) => {
      for (const e of readdirSync(dir, { withFileTypes: true })) {
        const ruta = join(dir, e.name);
        if (e.isDirectory()) anda(ruta);
        else if (e.name.endsWith('.jsx')) {
          for (const m of readFileSync(ruta, 'utf8').matchAll(/type="([a-z]+)"/g)) usados.add(m[1]);
        }
      }
    };
    anda(fileURLToPath(new URL('./components', import.meta.url)));
    const nativos = new Set(['button', 'checkbox', 'color', 'file', 'radio', 'range', 'submit']);
    const deTexto = [...usados].filter((t) => !nativos.has(t));
    // email y date son los que estaban fuera; si alguien añade otro, esta prueba lo recoge.
    expect(deTexto.sort()).toContain('email');
    for (const t of deTexto) {
      expect(regla[0]).not.toContain(`[type=${t}]`);
    }
  });
});

// La misma trampa, con los desplegables.
//
// Un <select> dentro de un .field lo cubre la regla de arriba. Uno fuera —en una fila de lista,
// con su botón de quitar al lado— no hereda nada y sale con el recuadro blanco del navegador en
// medio de un panel oscuro. No se ve desde el código: hay que mirarlo. Pasó con la moneda de
// cada suplidor en Ajustes.
describe('los desplegables de fuera de un .field se visten a mano', () => {
  const hojas = ['./skin.css', './admin-overrides.css']
    .map((f) => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, ' ');  // los comentarios se cuelan en el selector capturado

  // Reglas cuyo selector acaba en un `select` suelto: `.algo select{...}`. Las clases que se
  // llaman así (`.status-select`) no cuentan, porque el elemento ya lleva su propio estilo.
  const reglas = [...hojas.matchAll(/([^{}]*[\s>]select)\s*\{([^}]*)\}/g)]
    .filter(([, sel]) => !/:focus|\.field\s+select/.test(sel));

  it('hay alguna, o esta prueba no está mirando nada', () => {
    expect(reglas.length).toBeGreaterThan(0);
  });

  // Se juntan todas las reglas de un mismo selector: un retoque de maqueta dentro de una
  // consulta de medios (`.suplidor-fila select{flex:1}`) no tiene por qué repetir el vestido.
  it('todas dicen su fondo y su color de texto', () => {
    const porSelector = new Map();
    for (const [, sel, cuerpo] of reglas) {
      const clave = sel.trim().replace(/\s+/g, ' ');
      porSelector.set(clave, (porSelector.get(clave) || '') + ';' + cuerpo);
    }
    for (const [sel, cuerpo] of porSelector) {
      expect(cuerpo, sel).toMatch(/(^|;)\s*background\s*:/);
      expect(cuerpo, sel).toMatch(/(^|;)\s*color\s*:/);
    }
  });
});

// El minificador reescribe las consultas de medios a sintaxis de rango —(width<=760px)— que no
// existe antes de Safari 16.4, Chrome 104 ni Firefox 102. Un navegador que no entiende la
// consulta se salta el bloque ENTERO, y el sitio no tiene ni una consulta clásica: en un iPhone
// sin actualizar desde principios de 2023 la tienda salía con la maqueta de escritorio metida en
// 390px. Lo único que lo evita es build.cssTarget en vite.config.js. Es una línea fácil de
// borrar en una limpieza, y el estropicio no se ve desde un ordenador moderno.
describe('el objetivo del CSS compilado', () => {
  const config = readFileSync(new URL('../vite.config.js', import.meta.url), 'utf8');

  it('está puesto', () => {
    expect(config).toMatch(/cssTarget\s*:/);
  });

  it('incluye un Safari anterior al 16.4, que es de donde viene el problema', () => {
    const encontrado = config.match(/cssTarget\s*:\s*\[([^\]]*)\]/);
    const objetivos = encontrado ? encontrado[1] : '';
    const safari = objetivos.match(/safari(\d+)(?:\.(\d+))?/);
    expect(safari).not.toBeNull();
    const version = Number(safari[1]) + Number(safari[2] || 0) / 10;
    expect(version).toBeLessThan(16.4);
  });
});
