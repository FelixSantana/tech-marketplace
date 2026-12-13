import { useId } from 'react';
import { MAX_GARANTIA, MAX_SERIE, hoyISO } from '../../lib/cotizacion';
import { estadoDeGarantia, describirRestante, ETIQUETAS_ESTADO } from '../../lib/garantia';

const fechaCorta = (iso) => { const [a, m, d] = String(iso || '').split('-'); return a ? `${d}/${m}/${a}` : ''; };

// La garantía y el número de serie de cada renglón de una factura.
//
// Va en su propio bloque y no en el formulario de arriba porque QUÉ se vendió no se toca aquí
// —eso lo fija el pedido o el presupuesto del que salió la factura—, pero la garantía y la serie
// sí: el número de serie no se conoce hasta que el aparato sale por la puerta, y es justo lo que
// hace falta cuando alguien vuelve con él a reclamar.
export default function GarantiasDeFactura({ lineas, fecha, onChange }) {
  const uid = useId();
  const hoy = hoyISO();
  const cambiar = (i, campo, valor) => onChange(lineas.map((l, j) => (i === j ? { ...l, [campo]: valor } : l)));

  if (!lineas.length) return null;

  return (
    <div className="garantias-factura">
      <h3 className="subsection-title">Garantía y número de serie</h3>
      <p className="hint">La garantía se cuenta desde la fecha de esta factura. El número de serie es lo que identifica el aparato si el cliente vuelve a reclamar.</p>
      <div className="garantia-filas">
        {lineas.map((l, i) => {
          const g = estadoDeGarantia(fecha, l.garantia, hoy);
          return (
            <div className="garantia-fila" key={`gar-${i}`}>
              <div className="garantia-que">
                <strong>{l.descripcion}</strong>
                {l.cantidad > 1 && <small>{l.cantidad} unidades · una serie por renglón</small>}
              </div>
              <label htmlFor={`${uid}-${i}-g`}>Garantía
                <input id={`${uid}-${i}-g`} value={l.garantia || ''} maxLength={MAX_GARANTIA} placeholder="6 meses, 1 año…" onChange={(e) => cambiar(i, 'garantia', e.target.value)} />
              </label>
              <label htmlFor={`${uid}-${i}-s`}>Número de serie
                <input id={`${uid}-${i}-s`} value={l.serie || ''} maxLength={MAX_SERIE} placeholder="El del aparato" onChange={(e) => cambiar(i, 'serie', e.target.value)} />
              </label>
              <div className={`garantia-estado garantia-${g.estado}`}>
                <span>{ETIQUETAS_ESTADO[g.estado]}</span>
                {g.vence && <small>Hasta el {fechaCorta(g.vence)} · {describirRestante(g.dias)}</small>}
                {g.estado === 'desconocida' && g.texto && <small>No entendí «{g.texto}». Escríbela como «6 meses» o «1 año».</small>}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
