import { useState } from 'react';
import { getStockQty, getProductImages, hasVariants, getVariants, getVariant, getMinPrice } from '../hooks/useCatalog';
import { estadoDeProducto, ofertaDeProducto, textoDePocas, precioAConsultar, TEXTO_SIN_PRECIO, esPorEncargo, plazoDeEncargo, esServicio, MAX_POR_ENCARGO } from '../lib/vitrina';
import { rutaProducto } from '../lib/rutas';
import { rutaCategoria } from '../lib/categorias';
import { relacionados } from '../lib/relacionados';
import { useCerrarConEscape } from '../hooks/useCerrarConEscape';
import { textoDeDevolucion } from '../lib/politicas';

const variantStock = (v) => Math.max(0, Math.floor(Number(v?.stockQty) || 0));

// Comparte el enlace propio del producto: en movil abre el menu del sistema, y si no,
// lo copia al portapapeles.
async function compartir(product, avisar) {
  const url = `${window.location.origin}${rutaProducto(product)}`;
  try {
    if (navigator.share) { await navigator.share({ title: product.name, url }); return; }
    await navigator.clipboard.writeText(url);
    avisar('Enlace copiado');
  } catch { avisar(`Copia este enlace: ${url}`); }
}

export default function ProductDetail({ product, settings, productos, onAbrir, onClose, onAddCart, onOrderWhatsApp, showToast }) {
  useCerrarConEscape(onClose);
  const [imgIndex, setImgIndex] = useState(0);
  const [qty, setQty] = useState(1);
  const conVariantes = hasVariants(product);
  const variantes = getVariants(product);
  // Con una sola opcion no hay nada que elegir, se preselecciona.
  const [variantId, setVariantId] = useState(() => (conVariantes && variantes.length === 1 ? variantes[0].id : null));
  const imgs = getProductImages(product);
  const variant = getVariant(product, variantId);
  const totalStock = getStockQty(product);
  // Por encargo no se agota: no sale del almacen, se compra cuando el cliente lo pide. El tope
  // existe para que un error de tecleo no se convierta en un pedido de 500 unidades.
  const encargo = esPorEncargo(product);
  const plazo = plazoDeEncargo(product);
  const isOut = !encargo && totalStock <= 0;
  // Stock de lo que el cliente eligio realmente. Sin variante elegida no hay cantidad pedible.
  const stockQty = encargo ? MAX_POR_ENCARGO : (conVariantes ? variantStock(variant) : totalStock);
  const faltaElegir = conVariantes && !variant;
  const unitPrice = conVariantes ? (variant ? Number(variant.price) : getMinPrice(product)) : Number(product.price);
  const estado = estadoDeProducto(product);
  const oferta = ofertaDeProducto(product, unitPrice);
  const pocas = textoDePocas(product);
  const servicio = esServicio(product);
  const devolucion = textoDeDevolucion(settings);
  // Los otros de su categoria. La misma lista que pinta el servidor en el HTML de /p/<slug>:
  // si las dos difirieran, el visitante y el rastreador verian cosas distintas.
  const otros = relacionados(product, productos);

  // La cantidad valida se calcula al renderizar: antes un efecto la corregia despues de
  // pintar, lo que provocaba un render extra y podia mostrar un numero imposible por un instante.
  const cantidad = Math.min(Math.max(1, qty), Math.max(1, stockQty));

  let stockLabel, stockClass;
  if (encargo && !faltaElegir) { stockLabel = plazo; stockClass = 'encargo'; }
  else if (isOut) { stockLabel = 'Agotado'; stockClass = 'out'; }
  else if (faltaElegir) { stockLabel = `Elige ${product.variantAxis ? `una opción de ${product.variantAxis}` : 'una opción'}`; stockClass = 'low'; }
  else if (stockQty <= 0) { stockLabel = 'Esta opción está agotada'; stockClass = 'out'; }
  // Un servicio no se cuenta por unidades. El numero que lleva un mantenimiento es el que el
  // dueño escribio para que el boton no se apagara, no lo que tiene en un almacen: "1000
  // disponibles" debajo de "Mantenimiento de laptop" no dice nada y deja la ficha en ridiculo.
  // Agotado si lo pone en cero, en cambio, si significa algo: es como deja de ofrecerlo.
  else if (servicio) { stockLabel = ''; stockClass = ''; }
  else if (stockQty <= 3) { stockLabel = stockQty === 1 ? 'Queda 1 disponible' : `Quedan ${stockQty} disponibles`; stockClass = 'low'; }
  else { stockLabel = `${stockQty} disponibles`; stockClass = ''; }

  // Sin precio puesto no se puede comprar, pero sí preguntar: es justo para lo que sirve
  // publicar algo antes de tener el precio cerrado.
  const sinPrecio = precioAConsultar(unitPrice);
  const puedePedir = !isOut && !faltaElegir && stockQty > 0 && !sinPrecio;
  const puedePreguntar = !isOut && !faltaElegir && stockQty > 0;

  return (
    <div className="overlay" onClick={(e) => { if (e.target.classList.contains('overlay')) onClose(); }}>
      <div className="panel detail-panel">
        <div className="detail-carousel">
          <button className="detail-close" onClick={onClose}>✕</button>
          <button className="detail-share" onClick={() => compartir(product, (m) => showToast?.(m))} title="Compartir este producto" aria-label="Compartir este producto">
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="m8.6 13.5 6.8 4M15.4 6.5l-6.8 4"/></svg>
          </button>
          {imgs.length ? <img src={imgs[imgIndex]} alt={product.name} /> : <div className="placeholder">Sin imagen</div>}
          {isOut && <span className="detail-badge-out">Agotado</span>}
          {imgs.length > 1 && (
            <>
              <button className="carousel-arrow prev" onClick={() => setImgIndex((i) => (i - 1 + imgs.length) % imgs.length)}>‹</button>
              <button className="carousel-arrow next" onClick={() => setImgIndex((i) => (i + 1) % imgs.length)}>›</button>
              <div className="carousel-dots">{imgs.map((_, i) => (<span key={i} className={i === imgIndex ? 'active' : ''} />))}</div>
            </>
          )}
        </div>
        <div className="detail-body">
          {/* La categoria es un enlace a su pagina: es la forma de ver "las otras laptops" sin
              cerrar la ficha y volver a buscar. El servidor pinta el mismo enlace. */}
          {product.category && <div className="detail-cat"><a href={rutaCategoria(product.category)}>{product.category}</a></div>}
          {/* El h1 de /p/<slug>. Era un div, asi que esa pagina no declaraba su tema en
              ninguna parte del marcado. El servidor pinta el mismo h1 con la misma clase en el
              HTML que sirve, para que el rastreador y el visitante vean lo mismo. */}
          <h1 className="detail-name">{product.name}</h1>
          {product.description ? <div className="detail-desc">{product.description}</div> : <div className="detail-desc">Sin descripción.</div>}
          {/* El estado va pegado a la garantia: las dos responden a la misma duda de quien compra
              usado, y separarlas obliga a buscar la segunda despues de leer la primera. */}
          {estado && (
            <div className={`detail-estado estado-${estado.nivel || 'sin-nivel'}`}>
              {estado.nombre && <strong>{estado.nombre}</strong>}
              {estado.nota && <p>{estado.nota}</p>}
            </div>
          )}
          {product.warranty && <div className="card-warranty detail-warranty">Garantía: {product.warranty}</div>}
          {conVariantes && (
            <div className="variant-picker">
              <div className="variant-axis" id="variant-axis-label">{product.variantAxis || 'Opción'}</div>
              <div className="variant-options" role="group" aria-labelledby="variant-axis-label">
                {variantes.map((v) => {
                  const agotada = variantStock(v) <= 0;
                  return (
                    <button
                      key={v.id}
                      type="button"
                      className={`variant-option ${v.id === variantId ? 'active' : ''} ${agotada ? 'agotada' : ''}`}
                      disabled={agotada}
                      aria-pressed={v.id === variantId}
                      onClick={() => { setVariantId(v.id); setQty(1); }}
                    >
                      <span className="variant-option-label">{v.label}</span>
                      <span className="variant-option-price mono">{settings.currency} {Number(v.price).toLocaleString('es-DO')}</span>
                      {agotada && <span className="variant-option-out">Agotado</span>}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          <div className={`detail-price mono ${sinPrecio ? 'sin-precio' : ''}`}>
            {sinPrecio ? TEXTO_SIN_PRECIO : <>
            {faltaElegir && <span className="price-from">desde </span>}{settings.currency} {unitPrice.toLocaleString('es-DO')}
            {oferta && <span className="precio-antes">{settings.currency} {oferta.antes.toLocaleString('es-DO')}</span>}
            {oferta && <span className="detail-ahorro">Ahorras {settings.currency} {(oferta.antes - oferta.ahora).toLocaleString('es-DO')}</span>}</>}
          </div>
          {pocas && <div className="detail-pocas">{pocas} en existencia</div>}
          {stockLabel && <div className={`detail-stock ${stockClass}`}>{stockLabel}</div>}
          {puedePedir && <div className="qty-row"><span className="qlabel">Cantidad a pedir</span><div className="qty-stepper"><button disabled={cantidad <= 1} onClick={() => setQty(Math.max(1, cantidad - 1))}>−</button><span className="qty-val">{cantidad}</span><button disabled={cantidad >= stockQty} onClick={() => setQty(Math.min(stockQty, cantidad + 1))}>+</button></div></div>}
          {puedePedir && <button className="btn-primary" onClick={() => onAddCart(product.id, cantidad, variantId)}>Agregar {cantidad} al carrito</button>}
          <button className={`btn-wa ${!puedePreguntar || !settings.whatsapp ? 'disabled' : ''}`} disabled={!puedePreguntar || !settings.whatsapp} onClick={() => onOrderWhatsApp(product, cantidad, variantId)} style={{ marginTop: 8 }} title="Pedir solo este producto por WhatsApp">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.39 1.26 4.81L2 22l5.42-1.42a9.87 9.87 0 0 0 4.62 1.18h.01c5.46 0 9.9-4.45 9.9-9.91C21.96 6.45 17.5 2 12.04 2Zm5.8 14.06c-.24.68-1.4 1.3-1.93 1.38-.5.08-1.11.11-1.79-.11-.41-.13-.94-.3-1.61-.6-2.84-1.23-4.69-4.1-4.83-4.29-.14-.19-1.15-1.53-1.15-2.92s.72-2.07.98-2.35c.24-.27.53-.34.71-.34.18 0 .35 0 .5.01.17.01.38-.06.6.45.24.57.8 1.96.87 2.1.07.14.11.31.02.5-.09.19-.14.31-.28.47-.14.16-.29.36-.41.48-.14.14-.29.28-.12.56.14.28.75 1.24 1.62 2 1.11.99 2.05 1.3 2.33 1.44.28.14.44.12.6-.07.17-.19.71-.83.9-1.11.19-.28.38-.24.63-.14.26.09 1.64.77 1.92.91.28.14.47.21.53.33.07.12.07.68-.17 1.36Z" /></svg>
            {isOut ? 'Agotado' : faltaElegir ? 'Elige una opción' : !settings.whatsapp ? 'Configura tu WhatsApp' : sinPrecio ? 'Preguntar precio por WhatsApp' : 'Registrar y pedir por WhatsApp'}
          </button>
          {/* Lo mismo que se le declara a Google en esta ficha, dicho para quien compra, y
              puesto DESPUES del boton: ahi es donde quita el miedo a pulsar. Entre la garantia
              y el precio solo empujaba el precio hacia abajo. No va en un servicio, igual que
              no va en su schema: un mantenimiento no se devuelve. */}
          {!servicio && devolucion && <div className="detail-devolucion"><strong>{devolucion.resumen}</strong>{devolucion.detalle ? ` ${devolucion.detalle}` : ''}</div>}
          {puedePedir && settings.whatsapp && <div className="detail-total">Total: {settings.currency} {(unitPrice * cantidad).toLocaleString('es-DO')}</div>}
          {/* Enlaces de verdad: con el boton derecho se abren en otra pestaña y el rastreador
              los sigue. Con la pulsacion normal se cambia de ficha sin recargar. */}
          {otros.length > 0 && (
            <div className="relacionados">
              <h2 className="relacionados-titulo">Más en {product.category}</h2>
              <div className="relacionados-lista">
                {otros.map((p) => {
                  const precio = Number(getMinPrice(p)) || 0;
                  return (
                    <a
                      key={p.id}
                      className="relacionado"
                      href={rutaProducto(p)}
                      onClick={(e) => {
                        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0 || !onAbrir) return;
                        e.preventDefault();
                        onAbrir(p.id);
                      }}
                    >
                      <span className="relacionado-nombre">{p.name}</span>
                      <span className="relacionado-precio mono">{precioAConsultar(precio) ? TEXTO_SIN_PRECIO : `${settings.currency} ${precio.toLocaleString('es-DO')}`}</span>
                    </a>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
