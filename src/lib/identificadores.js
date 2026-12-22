// Marca, modelo y codigo de barras de un producto, para el lado del navegador.
//
// Copia de api/_lib/identificadores.cjs, por lo mismo que rutas.js: `src/` son modulos ES que
// Vite compila y `api/_lib/` es CommonJS que ejecuta Node. El porque de cada regla esta
// explicado alla; lo que importa aqui es que el panel valide el GTIN con la MISMA cuenta con la
// que el servidor decide publicarlo, para que el dueño no guarde un numero que luego desaparece
// del HTML sin que nadie se lo diga. Una prueba compara las dos copias.

const texto = (v, max) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max);

export const MAX_MARCA = 60;
export const MAX_MODELO = 60;

export const LARGOS_GTIN = [8, 12, 13, 14];

export function esGtinValido(valor) {
  const v = String(valor == null ? '' : valor).trim();
  if (!/^\d+$/.test(v) || !LARGOS_GTIN.includes(v.length)) return false;
  const digitos = v.split('').map(Number);
  const control = digitos.pop();
  let suma = 0;
  for (let i = digitos.length - 1, peso = 3; i >= 0; i -= 1, peso = peso === 3 ? 1 : 3) suma += digitos[i] * peso;
  return (10 - (suma % 10)) % 10 === control;
}

export function limpiarIdentificadores(datos) {
  const d = datos || {};
  return {
    marca: texto(d.marca, MAX_MARCA),
    modelo: texto(d.modelo, MAX_MODELO),
    gtin: String(d.gtin == null ? '' : d.gtin).replace(/[\s-]+/g, '').slice(0, 14),
  };
}

export const skuDe = (producto) => String((producto && producto.id) || '').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '');

// Lo que el panel enseña debajo del campo. Vacio no es un error: el campo es opcional.
export function avisoDeGtin(valor) {
  const v = String(valor == null ? '' : valor).replace(/[\s-]+/g, '');
  if (!v) return '';
  if (!/^\d+$/.test(v)) return 'El código de barras son solo números.';
  if (!LARGOS_GTIN.includes(v.length)) return `Un código de barras tiene 8, 12, 13 o 14 cifras, y este tiene ${v.length}.`;
  if (!esGtinValido(v)) return 'Ese código no cuadra: revisa alguna cifra. No se publicará así.';
  return '';
}
