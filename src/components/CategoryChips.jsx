import { rutaCategoria } from '../lib/categorias';

// Los filtros de categoría, que ahora son ENLACES y no botones.
//
// Eran botones, y eso tenía dos costes. Para el visitante: el filtro no se podía compartir ni
// abrir en otra pestaña, y el botón Atrás no lo deshacía. Para el buscador: un <button> no lleva
// a ninguna parte, así que las doce páginas de categoría existían sin que nada las enlazara.
//
// Siguen sin recargar la página: el clic normal lo atiende la aplicación. Lo que NO se toca es el
// clic con Ctrl, con Cmd o con la rueda, ni el clic derecho: eso es lo que el navegador entiende
// como "ábrelo aparte", y un preventDefault indiscriminado lo rompería.
export default function CategoryChips({ products, activeCategory, onElegir }) {
  const cats = new Set(products.map((p) => p.category).filter(Boolean));
  const all = ['Todos', ...Array.from(cats)];
  if (all.length <= 1) return <div className="chips" />;
  return (
    <nav className="chips" aria-label="Categorías">
      {all.map((c) => (
        <a
          key={c}
          className={`chip ${c === activeCategory ? 'active' : ''}`}
          href={c === 'Todos' ? '/' : rutaCategoria(c)}
          aria-current={c === activeCategory ? 'page' : undefined}
          onClick={(e) => {
            if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
            e.preventDefault();
            onElegir(c);
          }}
        >{c}</a>
      ))}
    </nav>
  );
}
