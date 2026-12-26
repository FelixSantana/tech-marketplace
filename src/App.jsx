import { useState, useEffect, useCallback, useMemo, lazy, Suspense } from 'react';
import Header from './components/Header';
import Categorias from './components/Categorias';
import TopBar from './components/TopBar';
import TrustBadges from './components/TrustBadges';
import StoreFooter from './components/StoreFooter';
import ProductGrid from './components/ProductGrid';
import ProductDetail from './components/ProductDetail';
import CartModal from './components/CartModal';
import CheckoutModal from './components/CheckoutModal';
import SolicitudModal from './components/SolicitudModal';
import Toast from './components/Toast';
import { SetupModal, LoginModal } from './components/admin/AuthModals';
// El panel entra por import() dinamico: asi NO viaja en lo que descarga un visitante de la
// tienda, que es quien no va a abrirlo nunca. Se midio: el paquete principal llevaba dentro
// "Panel de administracion", "Nueva cotizacion", "Embudo de venta" y los respaldos —todo el
// formulario de productos, las ordenes, las cotizaciones y los ajustes— para nada.
//
// El dueño paga una espera de medio segundo la primera vez que lo abre. El visitante, que es
// el que importa para vender, se ahorra el peso entero.
const AdminPanel = lazy(() => import('./components/admin/AdminPanel'));
import { useCatalog, getUnitPrice } from './hooks/useCatalog';
import { useCart } from './hooks/useCart';
import { useAuth } from './hooks/useAuth';
import { useToast } from './hooks/useToast';
import { netearApartados } from './lib/apartados';
import { buscarPorSlug, rutaProducto } from './lib/rutas';
import { buscarCategoria, rutaCategoria } from './lib/categorias';
import { registrarEvento } from './lib/eventos';
import { variablesDeMarca, VARIABLES } from './lib/color';
import './styles.css';
import './admin-overrides.css';
import './skin.css';   // capa estetica de la tienda; va al final para ganar por orden
import { tituloDePortada, tituloDeCategoria, tituloDeProducto } from './lib/titulos';
import { IconoEnchufe } from './components/Iconos';

export default function App() {
  const { settings, products, categories, setCategories, reservas, loading, loadError, fetchCatalog, saveCatalog } = useCatalog();
  // La tienda trabaja con lo disponible; el panel, mas abajo, con el stock real.
  const disponibles = useMemo(() => netearApartados(products, reservas), [products, reservas]);
  const { message, visible, showToast } = useToast();
  const { cart, addToCart, updateCartQty, removeFromCart, clearCart, cartCount } = useCart(disponibles, showToast);
  // El total va en la cabecera, asi que hay que calcularlo aqui.
  // Con variante elegida manda el precio de esa variante; sin ella, el del producto.
  const cartTotal = useMemo(() => cart.reduce((suma, ci) => {
    const p = disponibles.find((x) => x.id === ci.productId);
    if (!p) return suma;
    const precio = getUnitPrice(p, ci.variantId || null);
    return suma + (Number(precio) || 0) * ci.qty;
  }, 0), [cart, disponibles]);
  const { adminToken, setAdminToken, authRequest, authStatus } = useAuth();
  const [theme, setTheme] = useState(() => { try { return localStorage.getItem('theme') || 'light'; } catch { return 'light'; } });
  // La categoria se resuelve de la direccion ya al inicializar, antes del primer pintado: si se
  // esperara al efecto, quien entra por /c/laptops veria el catalogo entero parpadear primero.
  // El nombre exacto se confirma cuando llega el catalogo, en el efecto de mas abajo; aqui solo
  // se guarda lo que diga la URL para que el filtro arranque puesto.
  const [activeCategory, setActiveCategory] = useState(() => {
    const m = window.location.pathname.match(/^\/c\/([^/?#]+)/);
    return m ? decodeURIComponent(m[1]) : 'Todos';
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [detailProductId, setDetailProductId] = useState(null);

  // SE LLEGO DIRECTO A UNA FICHA, y entonces el catalogo NO se monta detras.
  //
  // El servidor sirve /p/<slug> como una pagina del producto y nada mas: 712 caracteres del
  // Dell, un h1. Al arrancar React se montaba encima el catalogo entero y la ficha quedaba
  // como una ventana sobre el. Google ejecuta el JavaScript, asi que lo que leia era lo
  // segundo: 8269 caracteres, las 60 tarjetas de la tienda, 60 enlaces a otras fichas y DOS
  // h1. Medido, no supuesto.
  //
  // Con eso, las 60 fichas se parecian entre si mucho mas de lo que se diferenciaban: el 90%
  // del texto de cada una era el mismo catalogo. De 76 paginas, Google tenia 7 indexadas y 46
  // "descubiertas" que nunca llego a rastrear. No es prueba de causa, pero es exactamente lo
  // que produce ese sintoma, y es lo unico de la lista que esta en nuestra mano.
  //
  // Se mira la direccion UNA vez, al arrancar. Abrir una ficha desde el catalogo sigue siendo
  // una ventana encima, que es lo que debe ser: ahi el catalogo ya estaba montado y volver a
  // el tiene que ser instantaneo. Esto solo cambia la primera carga.
  const [fichaSuelta, setFichaSuelta] = useState(() => window.location.pathname.startsWith('/p/'));

  // Abrir y cerrar el detalle cambia la direccion, para que el enlace se pueda compartir.
  const abrirDetalle = useCallback((id) => {
    setDetailProductId(id);
    registrarEvento('producto', id);
    const p = products.find((x) => x.id === id);
    if (p) window.history.pushState({ producto: id }, '', rutaProducto(p));
  }, [products]);

  // Al cerrar el detalle se vuelve a donde se estaba: a la categoria si se venia de ella, y a la
  // portada si no. Antes volvia siempre a '/', asi que quien llegaba a un producto desde
  // /c/laptops perdia el filtro al cerrarlo.
  const cerrarDetalle = useCallback(() => {
    setDetailProductId(null);
    // Quien llego por un enlace y cierra la ficha se queda en la tienda, no en una pagina en
    // blanco: aqui es cuando se monta el catalogo.
    setFichaSuelta(false);
    if (!window.location.pathname.startsWith('/p/')) return;
    const vuelta = activeCategory && activeCategory !== 'Todos' ? rutaCategoria(activeCategory) : '/';
    window.history.pushState({}, '', vuelta);
  }, [activeCategory]);

  // Tocar una categoria cambia la direccion, igual que abrir un producto: asi el filtro se puede
  // compartir por WhatsApp y existe una pagina que Google pueda indexar por "laptops".
  const irACategoria = useCallback((nombre) => {
    setActiveCategory(nombre);
    const ruta = nombre && nombre !== 'Todos' ? rutaCategoria(nombre) : '/';
    if (window.location.pathname !== ruta) window.history.pushState({ categoria: nombre }, '', ruta);
  }, []);
  const [modal, setModal] = useState(null);

  // Abrir y cerrar el formulario de cotización dejando la dirección coherente con lo que se ve.
  //
  // La dirección cambia —/cotizar— en vez de abrir el modal a secas, porque es un enlace que la
  // gente comparte: cabe en una respuesta de WhatsApp, en la biografía de Instagram o en una
  // tarjeta. Si no tuviera dirección propia, no habría forma de mandar a nadie directo aquí.
  const abrirSolicitud = useCallback(() => {
    setModal('solicitud');
    if (window.location.pathname.replace(/\/$/, '') !== '/cotizar') window.history.pushState({ solicitud: true }, '', '/cotizar');
  }, []);
  // Al cerrar se vuelve a donde estuviera, y si se entró directo por /cotizar, a la portada:
  // dejar esa dirección puesta con el formulario cerrado haría que recargar lo abriera otra vez.
  const cerrarSolicitud = useCallback(() => {
    setModal(null);
    if (window.location.pathname.replace(/\/$/, '') === '/cotizar') window.history.pushState({}, '', '/');
  }, []);
  const [checkoutItems, setCheckoutItems] = useState([]);
  const [checkoutFromCart, setCheckoutFromCart] = useState(false);
  // Se resuelve al inicializar para que no parpadee la tienda antes de abrirse el panel.
  const [isAdminRoute, setIsAdminRoute] = useState(() => window.location.pathname.replace(/\/$/, '') === '/admin');

  // Una visita por pestaña, y solo en la tienda: el panel no cuenta como visita.
  useEffect(() => {
    if (!window.location.pathname.startsWith('/admin')) registrarEvento('visita');
  }, []);

  // El titulo de la pestana sigue a lo que se esta viendo. Al compartir el enlace lo pone el
  // servidor; esto lo mantiene al navegar dentro de la aplicacion.
  //
  // Las reglas estan en lib/titulos.js, que es el mismo archivo del que tira el servidor: si
  // aqui se armara el titulo a mano, cambiaria solo al montar React.
  useEffect(() => {
    const abierto = detailProductId ? products.find((p) => p.id === detailProductId) : null;
    if (abierto) { document.title = tituloDeProducto(abierto, settings); return; }
    document.title = activeCategory && activeCategory !== 'Todos'
      ? tituloDeCategoria(activeCategory, settings)
      : tituloDePortada(settings);
  }, [detailProductId, products, settings, activeCategory]);

  // La direccion manda sobre lo que se ve: /p/<slug> abre ese producto y /c/<categoria> deja el
  // filtro puesto. El boton Atras del navegador pasa por aqui tambien, asi que deshace las dos
  // cosas en el orden en que se hicieron.
  useEffect(() => {
    const desdeRuta = () => {
      const ruta = window.location.pathname;
      // /cotizar abre el formulario de solicitud. Se resuelve ANTES de mirar si hay catalogo
      // porque es la unica ruta que no habla de productos: pedir una cotizacion de algo que no
      // esta publicado tiene que funcionar aunque el catalogo no haya cargado todavia —o
      // precisamente entonces, que es cuando el visitante no encuentra lo que busca—.
      if (ruta.replace(/\/$/, '') === '/cotizar') { setDetailProductId(null); setActiveCategory('Todos'); setModal('solicitud'); return; }
      if (!products.length) return;
      if (ruta.startsWith('/p/')) {
        const p = buscarPorSlug(products, ruta);
        setDetailProductId(p ? p.id : null);
        if (!p) window.history.replaceState({}, '', '/');
        return;
      }
      setDetailProductId(null);
      if (!ruta.startsWith('/c/')) { setActiveCategory('Todos'); return; }
      // La categoria que no existe en este catalogo no deja la tienda en blanco con un filtro
      // imposible: se cae a la portada. Pasa en cuanto el dueño renombra una categoria y alguien
      // abre el enlace viejo.
      const nombre = buscarCategoria(products, ruta);
      if (nombre) setActiveCategory(nombre);
      else { setActiveCategory('Todos'); window.history.replaceState({}, '', '/'); }
    };
    desdeRuta();
    window.addEventListener('popstate', desdeRuta);
    return () => window.removeEventListener('popstate', desdeRuta);
  }, [products]);
  const [adminConfigured, setAdminConfigured] = useState(null);

  useEffect(() => { document.documentElement.setAttribute('data-theme', theme === 'light' ? 'light' : 'dark'); try { localStorage.setItem('theme', theme); } catch {} }, [theme]);

  // Los datos del negocio para Google (schema.org/Store) se escribian aqui, desde el navegador.
  // Ya no: los pone el servidor, en api/_lib/negocio-schema.cjs.
  //
  // El motivo de que estuvieran aqui era que la portada se servia como archivo estatico y estos
  // datos viven en la base de datos. Dejo de ser cierto cuando `/` paso por api/portada. Desde
  // el navegador, Google solo los veia en su segunda pasada —la que ejecuta JavaScript y llega
  // dias despues, si llega—, justo el dato que decide si la tienda sale en "tienda de
  // computadoras cerca de mi". Ahora viaja en el HTML inicial.

  const colorMarca = settings.colorMarca;
  // El color de marca del dueño, puesto sobre la raiz del documento. Una propiedad escrita en el
  // elemento gana a cualquier regla de hoja de estilo, asi que con esto manda en los dos temas sin
  // duplicar nada en el CSS. Al borrarlo en Ajustes se quitan las propiedades y vuelve a mandar el
  // CSS de la plantilla, sin recargar.
  useEffect(() => {
    const raiz = document.documentElement;
    const vars = variablesDeMarca({ colorMarca });
    if (!vars) { VARIABLES.forEach((v) => raiz.style.removeProperty(v)); return; }
    Object.entries(vars).forEach(([v, valor]) => raiz.style.setProperty(v, valor));
  }, [colorMarca]);

  useEffect(() => { fetchCatalog(); }, [fetchCatalog]);

  // authStatus no depende del token, asi que esto corre una sola vez al abrir la pagina.
  useEffect(() => {
    let vivo = true;
    authStatus().then((r) => { if (vivo) setAdminConfigured(r.ok ? !!r.configured : false); });
    return () => { vivo = false; };
  }, [authStatus]);

  useEffect(() => {
    if (loading || !isAdminRoute || adminConfigured === null) return;
    if (!adminConfigured && !adminToken) { const t = setTimeout(() => setModal('setup'), 100); return () => clearTimeout(t); }
    const t = setTimeout(() => setModal(adminToken ? 'admin' : 'login'), 100);
    return () => clearTimeout(t);
  }, [loading, isAdminRoute, adminConfigured, adminToken]);

  const openAdmin = useCallback(() => {
    if (!isAdminRoute) { window.history.pushState({}, '', '/admin'); setIsAdminRoute(true); }
    if (adminToken) return setModal('admin');
    if (adminConfigured === false) return setModal('setup');
    setModal('login');
  }, [adminConfigured, adminToken, isAdminRoute]);

  const handleSetupComplete = useCallback(async (token) => {
    setAdminConfigured(true);
    setAdminToken(token);
    setModal('admin');
    showToast('Administrador creado correctamente');
  }, [setAdminToken, showToast]);

  const handleAddCart = useCallback((id, qty, variantId = null) => addToCart(id, qty, showToast, variantId), [addToCart, showToast]);
  const startCheckout = useCallback((items, fromCart = false) => { if (!settings.whatsapp) { showToast('Configura primero el WhatsApp de la tienda'); return; } registrarEvento('checkout'); setCheckoutItems(items); setCheckoutFromCart(fromCart); setModal('checkout'); }, [settings.whatsapp, showToast]);
  const handleSingleOrder = useCallback((product, qty = 1, variantId = null) => startCheckout([{ product, qty, variantId }]), [startCheckout]);
  const handleCartCheckout = useCallback(() => { const items = cart.map((ci) => { const product = disponibles.find((p) => p.id === ci.productId); return product ? { product, qty: ci.qty, variantId: ci.variantId || null } : null; }).filter(Boolean); if (!items.length) return showToast('Tu carrito está vacío.'); setModal(null); startCheckout(items, true); }, [cart, disponibles, startCheckout, showToast]);
  const handleLogout = () => { setAdminToken(''); setModal(null); showToast('Sesión cerrada'); };

  return <div id="app"><TopBar settings={settings} /><Header settings={settings} theme={theme} onToggleTheme={() => setTheme((t) => t === 'light' ? 'dark' : 'light')} searchTerm={searchTerm} setSearchTerm={setSearchTerm} cartCount={cartCount} cartTotal={cartTotal} onOpenCart={() => setModal('cart')} encabezado={activeCategory !== 'Todos' ? activeCategory : ''} sinTitulo={fichaSuelta} />{!fichaSuelta && <main><div className="catalogo"><TrustBadges settings={settings} /><Categorias products={products} activeCategory={activeCategory} onElegir={irACategoria} /><div className="catalogo-cuerpo">{loadError && !loading ? <div className="empty-state" style={{ padding: '70px 20px' }}><div className="glyph"><IconoEnchufe size={34} /></div><h3>No se pudo conectar con el catálogo</h3><p>{loadError}</p></div> : <ProductGrid products={disponibles} allProducts={disponibles} settings={settings} activeCategory={activeCategory} searchTerm={searchTerm} onOpenDetail={abrirDetalle} onAddCart={handleAddCart} onOrderWhatsApp={handleSingleOrder} />}</div></div></main>}<StoreFooter settings={settings} onCotizar={abrirSolicitud} />
    <button className="cart-fab" onClick={() => setModal('cart')} title="Ver carrito" aria-label="Ver carrito"><svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="9" cy="21" r="1"/><circle cx="20" cy="21" r="1"/><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6"/></svg>{cartCount > 0 && <span className="cart-badge" style={{ display: 'flex' }}>{cartCount}</span>}</button>
    {isAdminRoute && <button className="admin-fab admin-settings-fab" onClick={openAdmin} title="Panel de administrador" aria-label="Panel de administrador"><svg width="21" height="21" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M19.43 12.98c.04-.32.07-.65.07-.98s-.02-.66-.07-.98l2.11-1.65c.19-.15.24-.42.12-.64l-2-3.46c-.12-.22-.37-.31-.6-.22l-2.49 1c-.52-.4-1.08-.73-1.69-.98L14.5 2.42C14.47 2.18 14.25 2 14 2h-4c-.25 0-.46.18-.5.42L9.12 5.07c-.61.25-1.18.59-1.69.98l-2.49-1c-.23-.08-.48 0-.6.22l-2 3.46c-.13.22-.07.49.12.64l2.11 1.65c-.04.32-.08.65-.08.98s.03.66.08.98l-2.11 1.65c-.19.15-.24.42-.12.64l2 3.46c.12.22.37.31.6.22l2.49-1c.52.4 1.08.73 1.69.98l.38 2.65c.04.24.25.42.5.42h4c.25 0 .46-.18.5-.42l.38-2.65c.61-.25 1.18-.58 1.69-.98l2.49 1c.23.08.48 0 .6-.22l2-3.46c.12-.22.07-.49-.12-.64l-2.11-1.65zM12 15.5A3.5 3.5 0 1 1 12 8a3.5 3.5 0 0 1 0 7.5z"/></svg></button>}
    <Toast message={message} visible={visible} />{detailProductId && disponibles.some((p) => p.id === detailProductId) && <ProductDetail product={disponibles.find((p) => p.id === detailProductId)} settings={settings} productos={disponibles} onAbrir={abrirDetalle} onClose={cerrarDetalle} onAddCart={(id, qty, variantId) => { handleAddCart(id, qty, variantId); cerrarDetalle(); }} onOrderWhatsApp={handleSingleOrder} showToast={showToast} />}{modal === 'cart' && <CartModal cart={cart} products={disponibles} settings={settings} onClose={() => setModal(null)} onUpdateQty={updateCartQty} onRemove={removeFromCart} onClear={clearCart} onCheckout={handleCartCheckout} showToast={showToast} />}{modal === 'solicitud' && <SolicitudModal onClose={cerrarSolicitud} />}{modal === 'checkout' && <CheckoutModal items={checkoutItems} settings={settings} onClose={() => { setModal(null); setCheckoutItems([]); setCheckoutFromCart(false); }} onOrderCreated={() => { if (checkoutFromCart) clearCart(); showToast('Pedido registrado correctamente'); }} showToast={showToast} />}{modal === 'setup' && <SetupModal authRequest={authRequest} setAdminToken={setAdminToken} showToast={showToast} onGoLogin={() => setModal('login')} onSetupComplete={handleSetupComplete} />}{modal === 'login' && <LoginModal authRequest={authRequest} setAdminToken={setAdminToken} onLoginSuccess={() => setModal('admin')} onClose={() => setModal(null)} showToast={showToast} />}{modal === 'admin' && <Suspense fallback={<div className="overlay"><div className="panel" style={{ textAlign: 'center', padding: 40 }}>Abriendo el panel…</div></div>}><AdminPanel products={products} reservas={reservas} categories={categories} setCategories={setCategories} settings={settings} saveCatalog={saveCatalog} refreshCatalog={() => fetchCatalog({ silent: true })} adminToken={adminToken} authRequest={authRequest} setAdminToken={setAdminToken} onClose={() => setModal(null)} onLogout={handleLogout} showToast={showToast} /></Suspense>}</div>;
}
