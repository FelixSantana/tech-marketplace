import { datosDeNegocio } from '../lib/negocio';
import { nombreDeTienda } from '../lib/tienda';
import { textoDeDevolucion } from '../lib/politicas';

// El pie. Es la parte mas aburrida de la tienda y la que mas separa "tienda real"
// de "catalogo de alguien": RNC, direccion, horario, como se paga y que cubre la
// garantia. El cliente que duda baja hasta aqui antes de escribir por WhatsApp.
//
// Cada dato vacio se calla: mejor un pie corto y cierto que uno lleno e inventado.
export default function StoreFooter({ settings, onCotizar }) {
  const devolucion = textoDeDevolucion(settings);
  const negocio = datosDeNegocio(settings);
  const nombre = nombreDeTienda(settings);
  const hayUbicacion = negocio.direccion || negocio.horario || negocio.cobertura;
  return (
    <footer className="pie">
      <div className="pie-inner">
        <div className="pie-col">
          <strong>{nombre}</strong>
          {settings.tagline && <p>{settings.tagline}</p>}
          {negocio.rnc && <p className="pie-linea">RNC {negocio.rnc}</p>}
          {negocio.correo && <p className="pie-linea">{negocio.correo}</p>}
        </div>

        {hayUbicacion && (
          <div className="pie-col">
            <strong>Dónde estamos</strong>
            {negocio.direccion && <p className="pie-linea">{negocio.direccion}</p>}
            {negocio.horario && <p className="pie-linea">{negocio.horario}</p>}
            {negocio.cobertura && <p className="pie-linea">{negocio.cobertura}</p>}
          </div>
        )}

        {negocio.pagos.length > 0 && <div className="pie-col">
          <strong>Cómo se paga</strong>
          <ul className="pie-pagos">{negocio.pagos.map((p) => <li key={p}>{p}</li>)}</ul>
          {/* Cuando se afilie el enlace de pago de AZUL, aqui van sus logos. */}
        </div>}

        <div className="pie-col">
          <strong>Garantía y devoluciones</strong>
          <p className="pie-linea">La garantía de cada equipo aparece en su ficha, junto al precio.</p>
          {/* La devolucion sale de Ajustes, igual que el bloque que lee Google: si alguna vez
              dejan de coincidir es que alguien escribio una de las dos a mano. */}
          {devolucion && <p className="pie-linea pie-devolucion"><strong>{devolucion.resumen}</strong>{devolucion.detalle ? ` ${devolucion.detalle}` : ''}</p>}
          <p className="pie-linea">Para reclamar, escríbenos por WhatsApp con tu número de pedido.</p>
        </div>

        {/* La puerta de entrada de lo que no está publicado: varias unidades, equipos que hay
            que encargar, un montaje entero de oficina. El pie es donde baja el que no encontró
            lo que buscaba, así que es justo donde tiene que estar.

            Es un <a> con href de verdad, no un botón: se puede abrir en otra pestaña, copiar el
            enlace y compartirlo. El onClick solo evita la recarga cuando se pulsa normal, y
            deja pasar el clic con Ctrl, con Cmd o con el botón del medio, que son los que
            significan "ábremelo aparte". Mismo trato que los chips de categoría.

            Va a todo el ancho y no como una columna mas porque el numero de columnas cambia de
            una tienda a otra —las que no ponen direccion ni formas de pago tienen dos—, y una
            quinta columna caia sola a una segunda fila con tres huecos al lado. */}
        <div className="pie-col pie-llamada">
          <div>
            <strong>¿No encuentras lo que buscas?</strong>
            <p className="pie-linea">Pídenos una cotización: equipos por encargo, varias unidades o lo que necesite tu empresa.</p>
          </div>
          <a
            className="pie-cotizar"
            href="/cotizar"
            onClick={(e) => {
              if (!onCotizar) return;
              if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
              e.preventDefault();
              onCotizar();
            }}
          >Pedir una cotización</a>
        </div>
      </div>
      <div className="pie-legal">
        © {new Date().getFullYear()} {nombre} · Los precios pueden variar sin previo aviso
      </div>
    </footer>
  );
}
