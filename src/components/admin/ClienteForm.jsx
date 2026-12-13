import { useId, useMemo, useState } from 'react';
import { clienteNuevo, limpiarCliente, posiblesRepetidos, resumenDeCliente, MAX_NOMBRE, MAX_RNC, MAX_TELEFONO, MAX_CORREO, MAX_DIRECCION, MAX_NOTA } from '../../lib/clientes';

// El formulario de un cliente. Es el mismo en el panel de Clientes y en el que se abre sin salir
// de una cotización: si fueran dos, uno de los dos acabaría sin el campo del RNC.
//
// El aviso de repetidos AVISA, no bloquea. Una empresa puede tener dos sucursales con el mismo
// RNC y hay que poder guardarlas; lo que no puede pasar es tener «Juan Pérez» tres veces porque
// nadie miró antes de darle a guardar.
export default function ClienteForm({ inicial, clientes, ocupado, onGuardar, onCancelar, textoGuardar = 'Guardar cliente' }) {
  const [form, setForm] = useState(() => ({ ...clienteNuevo(), ...(inicial || {}) }));
  const uid = useId();
  const campo = (k) => (e) => setForm({ ...form, [k]: e.target.value });

  const repetidos = useMemo(() => posiblesRepetidos(clientes, form, inicial && inicial.id), [clientes, form, inicial]);
  const listo = Boolean(limpiarCliente(form));

  return (
    <div className="cliente-form">
      <div className="form-grid">
        <label htmlFor={`${uid}-n`}>Nombre o razón social<input id={`${uid}-n`} value={form.nombre} maxLength={MAX_NOMBRE} placeholder="Ferretería del Este SRL" onChange={campo('nombre')} /></label>
        <label htmlFor={`${uid}-r`}>RNC o cédula<input id={`${uid}-r`} value={form.rnc} maxLength={MAX_RNC} inputMode="numeric" placeholder="Solo los números" onChange={campo('rnc')} /></label>
        <label htmlFor={`${uid}-t`}>Teléfono<input id={`${uid}-t`} value={form.telefono} maxLength={MAX_TELEFONO} inputMode="tel" placeholder="(809) 555-1234" onChange={campo('telefono')} /></label>
        <label htmlFor={`${uid}-c`}>Correo<input id={`${uid}-c`} value={form.correo} maxLength={MAX_CORREO} type="email" placeholder="Opcional" onChange={campo('correo')} /></label>
        <label htmlFor={`${uid}-d`}>Dirección<input id={`${uid}-d`} value={form.direccion} maxLength={MAX_DIRECCION} placeholder="Calle, sector, ciudad" onChange={campo('direccion')} /></label>
        <label htmlFor={`${uid}-no`}>Nota interna<textarea id={`${uid}-no`} rows={2} maxLength={MAX_NOTA} value={form.nota} placeholder="Lo que te conviene recordar de este cliente. No sale impreso." onChange={campo('nota')} /></label>
      </div>

      {repetidos.length > 0 && (
        <div className="cliente-aviso" role="status">
          <strong>Puede que ya lo tengas guardado</strong>
          <ul>{repetidos.slice(0, 3).map((c) => <li key={c.id}>{c.nombre}{resumenDeCliente(c) ? ` — ${resumenDeCliente(c)}` : ''}</li>)}</ul>
          <small>Si de verdad es otro cliente, guárdalo igual.</small>
        </div>
      )}

      <div className="form-actions">
        <button className="btn-secondary" onClick={onCancelar}>Cancelar</button>
        <button className="btn-primary" disabled={ocupado || !listo} onClick={() => onGuardar(form)}>{textoGuardar}</button>
      </div>
    </div>
  );
}
