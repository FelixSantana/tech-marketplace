import { useId, useState } from 'react';
import { IconoDescargar } from '../Iconos';
import { mensajeDeFallo } from '../../lib/errorApi';

const RUTA = '/api/catalog?recurso=importar';
const money = (n, moneda = 'RD$') => `${moneda} ${Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Pegar la dirección de un producto del suplidor y que el formulario salga relleno.
//
// Rellena, no guarda. Lo que trae es un borrador: el dueño lo revisa, le cambia lo que quiera y
// pulsa Guardar como con cualquier producto escrito a mano. Por eso este bloque vive ARRIBA del
// formulario y no lo sustituye.
//
// El precio que propone sale del costo del suplidor más el margen de Ajustes. Se enseñan las
// dos cifras —lo que cuesta y lo que se pide— porque el error caro aquí es publicar un precio
// que nadie miró.
export default function ImportarProducto({ adminToken, moneda, onImportado, showToast }) {
  const [url, setUrl] = useState('');
  const [cargando, setCargando] = useState(false);
  const [resultado, setResultado] = useState(null);
  const [fallo, setFallo] = useState(null);
  const uid = useId();

  const importar = async () => {
    const limpia = url.trim();
    if (!limpia) return showToast('Pega la dirección del producto.');
    setCargando(true);
    setResultado(null);
    setFallo(null);
    try {
      const r = await fetch(RUTA, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: limpia }),
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) {
        const mensaje = mensajeDeFallo(r, data, 'No se pudo importar el producto.');
        // El aviso se queda en pantalla, no solo en el mensaje que se va a los segundos.
        // Cuando el fallo no lo puede arreglar el dueño pulsando otra vez —el suplidor nos
        // bloquea— hace falta que pueda LEERLO con calma y saber a quién reclamar.
        setFallo({ mensaje, ayuda: typeof data.ayuda === 'string' ? data.ayuda : '' });
        showToast(mensaje);
        return;
      }
      setResultado({ ...data, producto: data.producto || {} });
      onImportado(data.producto || {});
      showToast(`Datos traídos de ${data.suplidor}. Revisa y guarda.`);
    } catch (e) {
      setFallo({ mensaje: e.message, ayuda: '' });
      showToast(e.message);
    } finally { setCargando(false); }
  };

  const p = resultado && resultado.producto;

  return (
    <div className="importar-caja">
      <div className="importar-cabeza">
        <h3>Importar desde el suplidor</h3>
        <p>Pega la dirección del producto y relleno el formulario. Nada se guarda hasta que pulses Guardar.</p>
      </div>
      <div className="importar-fila">
        {/* El div.field no es decorativo: el aspecto de los campos del panel cuelga de
            `.field input`, y un input fuera de ahí sale con el recuadro blanco crudo del
            navegador en medio de un formulario oscuro. Ya pasó con el correo de Ajustes y hay
            una prueba en src/estilos.test.js que cuenta la historia. */}
        <div className="field"><input
          id={`${uid}-url`}
          type="url"
          inputMode="url"
          value={url}
          placeholder="https://…"
          aria-label="Dirección del producto en el suplidor"
          onChange={(e) => setUrl(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); importar(); } }}
        /></div>
        <button type="button" className="btn-primary" disabled={cargando} onClick={importar}>
          <IconoDescargar size={14} /> {cargando ? 'Trayendo…' : 'Traer datos'}
        </button>
      </div>

      {fallo && (
        <div className="importar-fallo" role="status">
          <strong>{fallo.mensaje}</strong>
          {fallo.ayuda && <p>{fallo.ayuda}</p>}
        </div>
      )}

      {p && (
        <div className="importar-resumen">
          <div className="importar-cifras">
            <span>{resultado.suplidor}</span>
            <strong className="mono">Costo {money(p.costo, p.moneda === 'DOP' ? moneda : p.moneda)}</strong>
            {p.precioSugerido > 0 && <strong className="mono importar-venta">Tu precio {money(p.precioSugerido, moneda)}</strong>}
          </div>
          {/* El stock que trae es el DEL SUPLIDOR. No se marca nada solo: que lo venda por
              encargo o que lo compre primero es decisión suya, no del importador. */}
          {p.disponibleEnSuplidor && <p className="importar-nota">El suplidor lo tiene en existencia: puedes marcarlo «por encargo» más abajo y venderlo sin comprarlo antes.</p>}
          {(p.avisos || []).length > 0 && (
            <ul className="importar-avisos">
              {p.avisos.map((a) => <li key={a}>{AVISOS[a] || a}</li>)}
            </ul>
          )}
          <p className="importar-nota">La descripción vino del suplidor. Reescríbela con tus palabras: Google penaliza el texto repetido entre tiendas.</p>
        </div>
      )}
    </div>
  );
}

// Los mismos códigos que devuelve api/_lib/importador.cjs, dichos para quien los lee en el panel.
const AVISOS = {
  SIN_PRECIO: 'No encontré el precio en esa página. Escríbelo tú.',
  SIN_NOMBRE: 'No encontré el nombre. Escríbelo tú.',
  MONEDA_DISTINTA: 'Ese suplidor cotizó en otra moneda de la habitual. Revisa la cifra.',
  FOTOS_NO_COPIADAS: 'No pude copiar las fotos a tu almacén. Súbelas a mano.',
};
