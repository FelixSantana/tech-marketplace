import { nombreDeTienda } from '../lib/tienda';

export default function Header({ settings, theme, onToggleTheme, searchTerm, setSearchTerm, cartCount = 0, cartTotal = 0, onOpenCart, encabezado = '', sinTitulo = false }) {
  const tienda = nombreDeTienda(settings);
  return (
    <>
      <header className="hero">
        <div className="brand-row">
          <div className="brand">
            {/* Con logo, el recuadro no pinta nada de su cosecha: el degradado de marca es el
                relleno de cuando NO hay logo, y detrás de un logo con fondo transparente se
                vería el violeta por los huecos de la ilustración. La clase va desde aquí y no
                con :has() en el CSS porque Safari no lo entiende hasta la 15.4. */}
            <div className={`mark${settings.logo ? ' mark-logo' : ''}`}>{settings.logo ? <img src={settings.logo} alt="Logo" /> : 'ST'}</div>
            <div>
              {/* El h1 de la pagina. No habia ninguno: la pagina entera no declaraba de que
                  trata. El nombre del negocio es lo que corresponde en una portada de catalogo.
                  En /c/<categoria> manda la categoria: esa pagina trata de las laptops, no del
                  negocio, y el nombre baja a parrafo para que no haya dos h1. Lo que se ve es lo
                  mismo —el estilo va por clase— y el servidor pinta esto igual en el HTML que
                  sirve, para que no cambie nada al montar React. */}
              {/* En una ficha abierta por su enlace, el h1 de la pagina es el del producto y
                  aqui no puede haber otro: una pagina con dos h1 no dice de que trata. El
                  nombre se ve igual, con la misma clase. */}
              {sinTitulo ? (
                <>
                  <div className="brand-name">{tienda}</div>
                  <div className="tagline">{settings.tagline || ''}</div>
                </>
              ) : encabezado ? (
                <>
                  <h1 className="brand-name">{encabezado}</h1>
                  {/* Clase propia porque el renglon de debajo pasa a ser otra cosa: en la
                      portada es el lema, que en telefono se calla porque roba la unica fila
                      util; aqui es el NOMBRE DEL NEGOCIO, y callarlo deja al visitante en una
                      pagina que dice "Laptops" sin decirle de quien son. */}
                  <div className="tagline tagline-tienda">{tienda}</div>
                </>
              ) : (
                <>
                  <h1 className="brand-name">{tienda}</h1>
                  <div className="tagline">{settings.tagline || ''}</div>
                </>
              )}
            </div>
          </div>

          {/* El buscador vive en la cabecera, como en las tres tiendas dominicanas
              que se miraron: es lo que mas se usa, y estaba una fila mas abajo
              compitiendo con las categorias. */}
          <div className="search-box header-search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="11" cy="11" r="7" /><path d="m21 21-4.3-4.3" /></svg>
            <input type="text" placeholder="Buscar producto..." value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} aria-label="Buscar producto" />
          </div>

          <div className="header-actions">
            {/* El carrito con su total a la vista: Cecomsa y Data Import lo hacen
                asi, y evita que el cliente tenga que abrirlo para saber cuanto lleva. */}
            <button className="header-cart" onClick={onOpenCart} aria-label={`Ver carrito, ${cartCount} artículo${cartCount === 1 ? '' : 's'}`}>
              <span className="header-cart-icono" aria-hidden="true">
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" /></svg>
                {cartCount > 0 && <span className="header-cart-badge">{cartCount}</span>}
              </span>
              <span className="header-cart-total">{settings.currency || 'RD$'} {Number(cartTotal || 0).toLocaleString('es-DO')}</span>
            </button>

            <button className="theme-toggle" onClick={onToggleTheme} title="Cambiar tema" aria-label="Cambiar tema">
              {theme === 'light' ? (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" /></svg>
              ) : (
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79Z" /></svg>
              )}
            </button>
          </div>
        </div>
      </header>
    </>
  );
}
