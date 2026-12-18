import { categoriasOrdenadas, rutaCategoria } from '../lib/categorias';

// Las categorías. Una columna al lado del catálogo en computadora, una fila que se desliza en
// el teléfono. El mismo marcado para las dos: lo que cambia es el CSS, no el HTML.
//
// Eran catorce enlaces del mismo tamaño en una franja horizontal, y esa franja se partía en dos
// filas incluso en una pantalla de 1440px. La segunda fila, con dos enlaces sueltos, se leía
// como un error de maquetación. En columna no hay nada que partir: caben catorce o cuarenta.
//
// Cada una lleva CUÁNTOS PRODUCTOS tiene. No es decoración: dice de antemano si vale la pena
// entrar, y de paso deja a la vista que una categoría de un solo producto no es una categoría.
//
// Son ENLACES y no botones. Para el visitante: el filtro se puede compartir, abrir en otra
// pestaña y deshacer con Atrás. Para el buscador: un <button> no lleva a ninguna parte, así que
// las páginas de categoría existirían sin que nada las enlazara. El clic normal lo atiende la
// aplicación sin recargar; el clic con Ctrl, Cmd, Shift o la rueda se deja pasar tal cual,
// porque es lo que el navegador entiende como "ábrelo aparte".
export default function Categorias({ products, activeCategory, onElegir }) {
  const cats = categoriasOrdenadas(products);
  // Sin categorías no se pinta NADA, ni un hueco: la rejilla se queda con todo el ancho. Es lo
  // mismo que hace el servidor, y tiene que serlo, o la página daría un salto al montar.
  if (!cats.length) return null;
  const todas = [{ nombre: 'Todos', slug: '', cuantos: products.length }, ...cats];
  return (
    <nav className="cats" aria-label="Categorías">
      {/* aria-hidden porque el <nav> ya se anuncia como "Categorías": sin esto se oye dos
          veces. En el teléfono se oculta, que la fila no necesita encabezado. */}
      <span className="cats-titulo" aria-hidden="true">Categorías</span>
      {todas.map((c) => (
        <a
          key={c.nombre}
          className={`cat ${c.nombre === activeCategory ? 'active' : ''}`}
          href={c.slug ? rutaCategoria(c.nombre) : '/'}
          aria-current={c.nombre === activeCategory ? 'page' : undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onElegir(c.nombre);
          }}
        >
          <span className="cat-nombre">{c.nombre}</span>
          <span className="cat-n">{c.cuantos}</span>
        </a>
      ))}
    </nav>
  );
}
