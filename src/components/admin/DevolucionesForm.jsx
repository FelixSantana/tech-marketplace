import { useId } from 'react';
import { ajustesDeDevolucion, faltaParaPublicar, MAX_DIAS_DEVOLUCION } from '../../lib/politicas';

// La política de devolución, para declarársela a Google.
//
// Mientras el dueño no conteste no se publica nada, y eso es a propósito: "7 días" por defecto
// sería una promesa que él no ha hecho y que su cliente puede reclamarle. Por eso el primer
// interruptor no es "¿aceptas devoluciones?" sino "¿quieres declarar tu política?": decir que
// NO las aceptas también es una respuesta, y Google la admite igual de bien que un sí.
export default function DevolucionesForm({ devoluciones, setDevoluciones, settings }) {
  const uid = useId();
  const d = ajustesDeDevolucion({ devoluciones });
  const cambiar = (campo, valor) => setDevoluciones({ ...devoluciones, [campo]: valor });
  const falta = faltaParaPublicar({ ...settings, devoluciones });

  return (
    <div className="devoluciones-form">
      <label className="switch-row" htmlFor={`${uid}-conf`}>
        <input id={`${uid}-conf`} type="checkbox" checked={d.configurado} onChange={(e) => cambiar('configurado', e.target.checked)} />
        <span>
          <strong>Declarar mi política de devolución</strong>
          <small>Apagado no se publica nada. Google la pide para las fichas de comerciantes: un producto que la declara compite mejor que uno que no.</small>
        </span>
      </label>

      {d.configurado && (
        <>
          <label className="switch-row" htmlFor={`${uid}-acepta`}>
            <input id={`${uid}-acepta`} type="checkbox" checked={d.acepta} onChange={(e) => cambiar('acepta', e.target.checked)} />
            <span>
              <strong>Acepto devoluciones</strong>
              <small>Desmarcado se publica "no se aceptan devoluciones", que es una política válida y es mejor que no decir nada.</small>
            </span>
          </label>

          {d.acepta && (
            <>
              <div className="field">
                <label htmlFor={`${uid}-dias`}>Plazo para devolver (días)</label>
                <input id={`${uid}-dias`} type="number" min="1" max={MAX_DIAS_DEVOLUCION} value={devoluciones.dias || ''} onChange={(e) => cambiar('dias', e.target.value)} placeholder="7" />
                <div className="hint">Contados desde que el cliente lo recibe. Es lo que te va a reclamar si lo incumples, así que pon el que de verdad cumples.</div>
              </div>

              <div className="field">
                <label htmlFor={`${uid}-donde`}>Dónde se devuelve</label>
                <select id={`${uid}-donde`} value={d.donde} onChange={(e) => cambiar('donde', e.target.value)}>
                  <option value="tienda">El cliente lo trae a la tienda</option>
                  <option value="correo">Lo manda por mensajería</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor={`${uid}-paga`}>Quién paga el envío de vuelta</label>
                <select id={`${uid}-paga`} value={d.quienPaga} onChange={(e) => cambiar('quienPaga', e.target.value)}>
                  <option value="cliente">El cliente</option>
                  <option value="tienda">La tienda (devolución gratis)</option>
                </select>
                <div className="hint">Si lo traen a la tienda no hay envío que pagar, pero Google pregunta igual.</div>
              </div>
            </>
          )}

          {falta && <div className="hint hint-aviso">{falta}</div>}
        </>
      )}
    </div>
  );
}
