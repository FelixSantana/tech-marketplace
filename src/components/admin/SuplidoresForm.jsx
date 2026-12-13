import { useId, useState } from 'react';
import { MONEDAS, MAX_SUPLIDORES } from '../../lib/suplidores';
import { mensajeDeFallo } from '../../lib/errorApi';
import { IconoDescargar } from '../Iconos';

const RUTA = '/api/catalog?recurso=importar';
const cifra = (n) => Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// Las tiendas que el dueño añade por su cuenta.
//
// POR QUÉ SE PRUEBA ANTES DE GUARDAR: el host es la mitad del trabajo. La otra mitad es que esa
// tienda publique su catálogo en la API de WooCommerce, y eso no se sabe mirando la dirección.
// Guardar a ciegas y descubrir tres días después, con un cliente esperando, que la tienda no
// tiene API es la forma más rápida de que deje de confiar en el importador. Así que el botón no
// dice "agregar": dice "probar", y lo que enseña es EL PRODUCTO que encontró, con su nombre y su
// costo, que es lo único que demuestra que de verdad lo leyó.
//
// LA MONEDA LA ELIGE ÉL. La prueba dice la que declaró la tienda y se deja preseleccionada, pero
// el selector queda a la vista: una tienda puede declarar USD en su API y cobrar en pesos, y
// confundirlas publica una laptop a sesenta veces su precio.
export default function SuplidoresForm({ suplidores, setSuplidores, adminToken, showToast }) {
  const [url, setUrl] = useState('');
  const [probando, setProbando] = useState(false);
  const [hallazgo, setHallazgo] = useState(null);
  const [fallo, setFallo] = useState(null);
  const uid = useId();

  const lleno = suplidores.length >= MAX_SUPLIDORES;

  const probar = async () => {
    const limpia = url.trim();
    if (!limpia) return showToast('Pega la dirección de un producto de ese suplidor.');
    setProbando(true);
    setHallazgo(null);
    setFallo(null);
    try {
      const r = await fetch(RUTA, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: limpia, probar: true }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        const mensaje = mensajeDeFallo(r, data, 'No pude leer esa tienda.');
        setFallo({ mensaje, ayuda: typeof data.ayuda === 'string' ? data.ayuda : '' });
        showToast(mensaje);
        return;
      }
      setHallazgo({
        host: data.host,
        producto: data.producto || {},
        nombre: data.host,
        moneda: MONEDAS.includes(data.monedaDeLaTienda) ? data.monedaDeLaTienda : MONEDAS[0],
      });
    } catch (e) {
      setFallo({ mensaje: e.message, ayuda: '' });
      showToast(e.message);
    } finally { setProbando(false); }
  };

  const agregar = () => {
    setSuplidores([...suplidores, { host: hallazgo.host, nombre: hallazgo.nombre.trim() || hallazgo.host, moneda: hallazgo.moneda }]);
    setHallazgo(null);
    setUrl('');
    showToast('Suplidor agregado. Pulsa «Guardar ajustes» para que quede.');
  };

  const quitar = (host) => setSuplidores(suplidores.filter((s) => s.host !== host));
  const cambiarMoneda = (host, moneda) => setSuplidores(suplidores.map((s) => (s.host === host ? { ...s, moneda } : s)));

  const p = hallazgo && hallazgo.producto;

  return (
    <div className="suplidores">
      {suplidores.length > 0 && (
        <ul className="suplidor-lista">
          {suplidores.map((s) => (
            <li key={s.host} className="suplidor-fila">
              <div className="suplidor-datos">
                <strong>{s.nombre}</strong>
                <span className="mono">{s.host}</span>
              </div>
              <select aria-label={`Moneda de ${s.nombre}`} value={s.moneda} onChange={(e) => cambiarMoneda(s.host, e.target.value)}>
                {MONEDAS.map((m) => <option key={m} value={m}>{m}</option>)}
              </select>
              <button type="button" className="icon-btn" title={`Quitar ${s.nombre}`} onClick={() => quitar(s.host)}>✕</button>
            </li>
          ))}
        </ul>
      )}

      {lleno ? (
        <p className="hint">Llegaste al tope de {MAX_SUPLIDORES} suplidores. Quita uno para añadir otro.</p>
      ) : (
        <>
          <div className="importar-fila">
            {/* El div.field no es decorativo: el aspecto de los campos del panel cuelga de
                `.field input`. Ver la nota en ImportarProducto.jsx. */}
            <div className="field"><input
              id={`${uid}-url`}
              type="url"
              inputMode="url"
              value={url}
              placeholder="https://latienda.com/producto/algo/"
              aria-label="Dirección de un producto del suplidor nuevo"
              onChange={(e) => setUrl(e.target.value)}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); probar(); } }}
            /></div>
            <button type="button" className="btn-secondary" disabled={probando} onClick={probar}>
              <IconoDescargar size={14} /> {probando ? 'Probando…' : 'Probar'}
            </button>
          </div>
          <p className="hint">Pega el enlace de cualquier producto de esa tienda. Compruebo que puedo leerla y te enseño lo que encontré antes de agregarla. Solo funciona con tiendas hechas en WooCommerce.</p>
        </>
      )}

      {fallo && (
        <div className="importar-fallo" role="status">
          <strong>{fallo.mensaje}</strong>
          {fallo.ayuda && <p>{fallo.ayuda}</p>}
        </div>
      )}

      {hallazgo && (
        <div className="suplidor-hallazgo" role="status">
          <div className="suplidor-hallado">
            {p.foto && <img src={p.foto} alt="" width={48} height={48} loading="lazy" />}
            <div>
              <strong>{p.nombre || 'Un producto sin nombre'}</strong>
              <span className="mono">
                {p.costo > 0 ? `${p.moneda} ${cifra(p.costo)}` : 'Sin precio en la API'}
                {/* Si cotiza en otra moneda, lo que importa es la cifra en pesos: es la única
                    que se puede comparar con lo que ya hay en el catálogo. */}
                {p.costoLocal > 0 && p.moneda !== p.monedaLocal && ` · ${p.monedaLocal} ${cifra(p.costoLocal)}`}
              </span>
            </div>
          </div>
          <p className="hint">Leí esto de <span className="mono">{hallazgo.host}</span>. Si es el producto del enlace, la tienda se puede importar.</p>
          <div className="field"><label htmlFor={`${uid}-nombre`}>Cómo lo llamas</label><input
            id={`${uid}-nombre`}
            type="text"
            maxLength={40}
            value={hallazgo.nombre}
            placeholder={hallazgo.host}
            onChange={(e) => setHallazgo({ ...hallazgo, nombre: e.target.value })}
          /></div>
          <div className="field"><label htmlFor={`${uid}-moneda`}>Moneda en la que cotiza</label><select
            id={`${uid}-moneda`}
            value={hallazgo.moneda}
            onChange={(e) => setHallazgo({ ...hallazgo, moneda: e.target.value })}
          >
            {MONEDAS.map((m) => <option key={m} value={m}>{m}</option>)}
          </select>
          <div className="hint">Su API declaró {p.moneda || '—'}. Confírmalo mirando un precio en su página: si lo que se cobra son pesos, aquí va DOP aunque su API diga otra cosa.</div></div>
          <div className="suplidor-acciones">
            <button type="button" className="btn-primary" onClick={agregar}>Agregar este suplidor</button>
            <button type="button" className="btn-secondary" onClick={() => setHallazgo(null)}>Cancelar</button>
          </div>
        </div>
      )}
    </div>
  );
}
