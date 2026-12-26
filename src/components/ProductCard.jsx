import { getStockQty, getPrimaryImage, getMinPrice, getVariants } from '../hooks/useCatalog';
import { rutaProducto } from '../lib/rutas';
import { estadoDeProducto, ofertaDeProducto, textoDePocas, precioAConsultar, TEXTO_SIN_PRECIO, esPorEncargo, plazoDeEncargo } from '../lib/vitrina';
import { cuantos } from '../lib/texto';

// Cuantas fotos se cargan de inmediato. La portada pintaba las 60 de golpe, y 62 peticiones
// de imagen compiten con lo que el visitante SI esta mirando: las primeras filas. El resto se
// cargan cuando se acercan, que es lo que hace `lazy`.
//
// Ocho y no menos porque las de arriba no deben diferirse nunca: una foto que el navegador
// decide cargar tarde es una foto que aparece tarde, y esa es la primera impresion de la
// tienda. En un monitor ancho caben cinco o seis en la primera fila.
const PRIMERAS = 8;

export default function ProductCard({ product, settings, onOpenDetail, onAddCart, onOrderWhatsApp, posicion = 0 }) {
  const stockQty = getStockQty(product);
  // Lo que va por encargo nunca esta agotado: no se tiene, se consigue.
  const encargo = esPorEncargo(product);
  const plazo = plazoDeEncargo(product);
  const isOut = !encargo && stockQty <= 0;
  const img = getPrimaryImage(product);
  // Con variantes no hay un precio ni un stock unico que la tarjeta pueda usar: el cliente
  // tiene que abrir el detalle y elegir. Sin variantes, la tarjeta se comporta como siempre.
  //
  // Con UNA sola variante no hay nada que elegir: esa variante es el producto. La tarjeta decia
  // "Ver opciones" y "desde RD$X", y el clic llevaba a una pantalla donde la unica opcion venia
  // ya marcada —un paso de mas para llegar al mismo sitio, y un "desde" que insinua que hay algo
  // mas barato escondido—. Asi que a partir de dos variantes la tarjeta manda al detalle, y con
  // una sola compra directo, pasando el id de esa variante, que es la que lleva precio y stock.
  // El detalle ya la preseleccionaba desde siempre; esto es lo mismo, un paso antes.
  const variantes = getVariants(product);
  const conVariantes = variantes.length > 1;
  const unica = variantes.length === 1 ? variantes[0] : null;
  const variantePedida = unica ? unica.id : null;
  const estado = estadoDeProducto(product);
  // Contra el precio que se enseña: con variantes la tarjeta muestra el minimo.
  const oferta = ofertaDeProducto(product, getMinPrice(product));
  const pocas = textoDePocas(product);
  // Sin precio no hay compra: ni carrito ni total. Solo preguntar.
  const sinPrecio = precioAConsultar(getMinPrice(product));
  const openDetail = () => onOpenDetail(product.id);

  // El nombre es un enlace de verdad, no un div que escucha clics.
  //
  // Las paginas /p/<slug> estaban montadas y bien hechas —titulo, precio, foto y datos
  // estructurados servidos desde el servidor— pero NADA las enlazaba: la URL solo aparecia con
  // history.pushState una vez dentro. Un rastreador que llega a la portada no tenia ningun
  // <a href> que seguir, asi que para Google esas paginas no existian.
  //
  // Al hacer clic se sigue abriendo el detalle sin recargar, como siempre. Lo que no se toca es
  // el clic con Ctrl, Cmd o rueda: ahi se deja al navegador abrir su pestaña, que es lo que la
  // gente espera de un enlace. El texto del enlace es el nombre del producto, que ademas es la
  // señal que Google lee para saber de que va la pagina de destino.
  const irAlDetalle = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    openDetail();
  };

  return (
    <div className="card" onClick={() => onOpenDetail(product.id)}>
      <div className="img-wrap">
        {img ? <img src={img} alt={product.name} loading={posicion < PRIMERAS ? 'eager' : 'lazy'} decoding="async" /> : <span className="placeholder">Sin imagen</span>}
        {isOut && <span className="badge-out">Agotado</span>}
        {/* Agotado y "quedan pocas" nunca juntos: el primero ya lo dice todo. La oferta si
            convive con la urgencia, porque son dos razones distintas para decidirse.
            Cada distintivo tiene su esquina y por eso los tres caben sin tocarse: el descuento
            arriba a la izquierda —donde empieza la mirada—, la urgencia arriba a la derecha y
            el estado abajo a la izquierda. "Agotado" ocupa el sitio del descuento, pero nunca
            salen los dos. */}
        {!isOut && oferta && <span className="badge-oferta">−{oferta.porciento}%</span>}
        {!isOut && pocas && <span className="badge-pocas">{pocas}</span>}
        {/* El estado se enseña tambien en un agotado: saber como esta el equipo sigue
            importando cuando se pregunta si va a volver a entrar. */}
        {estado && estado.corto && <span className={`badge-estado estado-${estado.nivel}`}>{estado.corto}</span>}
      </div>
      <div className="card-body">
        {product.category && <div className="card-cat">{product.category}</div>}
        <h2 className="card-name"><a href={rutaProducto(product)} onClick={irAlDetalle}>{product.name}</a></h2>
        {product.description && <div className="card-desc">{product.description}</div>}
        <div className={`card-price mono ${sinPrecio ? 'sin-precio' : ''}`}>
          {sinPrecio ? TEXTO_SIN_PRECIO : <>
          {conVariantes && <span className="price-from">desde </span>}
          <span className="currency">{settings.currency}</span>{getMinPrice(product).toLocaleString('es-DO')}</>}
          {/* El tachado va DESPUES del precio real y mas pequeño: lo que tiene que quedarse en
              la cabeza es lo que cuesta hoy, no lo que costaba. */}
          {!sinPrecio && oferta && <span className="precio-antes">{settings.currency} {oferta.antes.toLocaleString('es-DO')}</span>}
        </div>
        {/* El nivel ya va sobre la foto; aqui queda la nota, que es la que de verdad convence.
            Sin recuadro: la tarjeta ya lleva precio, tachado, dos distintivos, garantia y
            opciones, y una caja mas competiria con todo lo demas. */}
        {estado && estado.nota && <div className="card-estado-nota">{estado.nota}</div>}
        {/* La garantia va debajo del precio, en gris y sin gritar. Es
            la linea que en Data Import ocupa "Impuestos incluidos": una condicion
            de compra, no un adorno. Vendiendo equipos usados, es LA condicion. */}
        {plazo && <div className="card-encargo">{plazo}</div>}
        {product.warranty && <div className="card-warranty">Garantía: {product.warranty}</div>}
        {conVariantes && <div className="card-variants-hint">{cuantos(variantes.length, 'opción', 'opciones')} de {product.variantAxis}</div>}
        {/* "1 opción de Color" no dice nada; "Color: Negro" sí, y es el dato que el cliente
            quería saber antes de abrir nada. */}
        {unica && unica.label && <div className="card-variants-hint">{product.variantAxis}: {unica.label}</div>}

        <div className="card-actions">
          {/* Accion principal en el color de la tienda, con texto y a todo lo ancho:
              es el patron de las tres tiendas dominicanas. Pedir por WhatsApp pasa a
              segunda linea, para el que prefiere hablar antes de comprar. */}
          <button className="btn-cart-add" disabled={isOut || sinPrecio} onClick={(e) => { e.stopPropagation(); if (conVariantes) return openDetail(); onAddCart(product.id, 1, variantePedida); }}>
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="9" cy="21" r="1" /><circle cx="20" cy="21" r="1" /><path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" /></svg>
            <span>{isOut ? 'Agotado' : sinPrecio ? 'Sin precio aún' : conVariantes ? 'Ver opciones' : 'Añadir al carrito'}</span>
          </button>
          <button className={`btn-wa card-wa ${isOut || !settings.whatsapp ? 'disabled' : ''}`} disabled={isOut || !settings.whatsapp} onClick={(e) => { e.stopPropagation(); if (conVariantes) return openDetail(); onOrderWhatsApp(product, 1, variantePedida); }} title="Pedir por WhatsApp">
            <svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12.04 2C6.58 2 2.13 6.45 2.13 11.91c0 1.75.46 3.39 1.26 4.81L2 22l5.42-1.42a9.87 9.87 0 0 0 4.62 1.18h.01c5.46 0 9.9-4.45 9.9-9.91C21.96 6.45 17.5 2 12.04 2Zm5.8 14.06c-.24.68-1.4 1.3-1.93 1.38-.5.08-1.11.11-1.79-.11-.41-.13-.94-.3-1.61-.6-2.84-1.23-4.69-4.1-4.83-4.29-.14-.19-1.15-1.53-1.15-2.92s.72-2.07.98-2.35c.24-.27.53-.34.71-.34.18 0 .35 0 .5.01.17.01.38-.06.6.45.24.57.8 1.96.87 2.1.07.14.11.31.02.5-.09.19-.14.31-.28.47-.14.16-.29.36-.41.48-.14.14-.29.28-.12.56.17.28.75 1.24 1.62 2 1.11.99 2.05 1.3 2.33 1.44.28.14.44.12.6-.07.17-.19.71-.83.9-1.11.19-.28.38-.24.63-.14.26.09 1.64.77 1.92.91.28.14.47.21.53.33.07.12.07.68-.17 1.36Z" /></svg>
            <span>{sinPrecio ? 'Preguntar precio' : 'Pedir por WhatsApp'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
