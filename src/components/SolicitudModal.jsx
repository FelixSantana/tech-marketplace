import { useId, useState } from 'react';
import { LIMITES, faltaEnSolicitud } from '../lib/solicitud';

// "Pide tu cotización": el formulario para lo que NO está en el catálogo.
//
// El carrito atiende a quien ya eligió. Esto atiende al que escribe "necesito quince laptops
// para mi oficina", que es la venta grande y la que antes se perdía: esa conversación ocurría
// por fuera, sin quedar registrada y sin que el cliente entrara en la agenda.
//
// TRES CAMPOS OBLIGATORIOS Y NADA MÁS: nombre, WhatsApp y qué necesita. Todo lo demás —empresa,
// RNC, correo, cantidad, para cuándo— ayuda a cotizar mejor, pero pedirlo de golpe convierte un
// formulario de treinta segundos en un trámite, y el que iba a escribir cierra la pestaña. Lo
// opcional va debajo y se ve que es opcional.
export default function SolicitudModal({ onClose }) {
  const uid = useId();
  const [form, setForm] = useState({ nombre: '', telefono: '', empresa: '', rnc: '', correo: '', necesita: '', cantidad: '', plazo: '' });
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState(null);
  const [listo, setListo] = useState(false);

  const poner = (campo) => (e) => { setForm((f) => ({ ...f, [campo]: e.target.value })); setError(null); };

  async function enviar(e) {
    e.preventDefault();
    if (enviando) return;
    // La misma comprobación que hace el servidor, para no gastar un viaje en decir lo que ya se
    // sabe aquí. La que vale es la suya: esta solo adelanta el aviso.
    const falta = faltaEnSolicitud(form);
    if (falta) { setError(falta); return; }
    setEnviando(true);
    try {
      const r = await fetch('/api/orders?recurso=solicitud', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form),
      });
      const datos = await r.json().catch(() => ({}));
      if (!r.ok) {
        setError({ campo: datos.campo || '', mensaje: datos.message || 'No se pudo enviar. Intenta de nuevo.' });
        setEnviando(false);
        return;
      }
      setListo(true);
    } catch (err) {
      console.error('solicitud de cotización', err);
      setError({ campo: '', mensaje: 'No se pudo conectar. Revisa tu internet e intenta de nuevo.' });
    }
    setEnviando(false);
  }

  if (listo) {
    return (
      <div className="overlay checkout-overlay">
        <div className="panel checkout-panel solicitud-panel checkout-done">
          <div className="checkout-done-mark" aria-hidden="true">✓</div>
          <h2>Solicitud enviada</h2>
          <p>Ya la tenemos. Te escribimos por WhatsApp con los precios lo antes posible.</p>
          <button type="button" className="btn-primary" onClick={onClose}>Cerrar</button>
        </div>
      </div>
    );
  }

  const malo = (campo) => (error && error.campo === campo ? 'campo-con-error' : undefined);

  return (
    <div className="overlay checkout-overlay" onClick={(e) => { if (e.target.classList.contains('overlay') && !enviando) onClose(); }}>
      <form className="panel checkout-panel solicitud-panel" onSubmit={enviar}>
        <div className="checkout-head">
          <div>
            <span className="checkout-kicker">COTIZACIÓN</span>
            <h2>Pide tu cotización</h2>
            <p>¿Necesitas algo que no está en el catálogo, o varias unidades? Cuéntanos y te mandamos precios.</p>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} disabled={enviando} aria-label="Cerrar">✕</button>
        </div>

        <div className="form-grid">
          <label htmlFor={`${uid}-nombre`}>Nombre completo
            <input id={`${uid}-nombre`} className={malo('nombre')} value={form.nombre} onChange={poner('nombre')} placeholder="Tu nombre" autoFocus maxLength={LIMITES.nombre} />
          </label>
          <label htmlFor={`${uid}-telefono`}>WhatsApp
            <input id={`${uid}-telefono`} className={malo('telefono')} value={form.telefono} onChange={poner('telefono')} placeholder="809 555 1234" inputMode="tel" maxLength={LIMITES.telefono} />
          </label>
          <label className="checkout-notes" htmlFor={`${uid}-necesita`}>¿Qué necesitas?
            <textarea id={`${uid}-necesita`} className={malo('necesita')} value={form.necesita} onChange={poner('necesita')} rows={4} maxLength={LIMITES.necesita}
              placeholder="Ejemplo: 15 laptops para oficina, i5 de octava en adelante, 8GB de RAM y disco sólido. Con Windows instalado." />
            <span className="campo-cuenta">{form.necesita.length} / {LIMITES.necesita}</span>
          </label>
        </div>

        <details className="solicitud-extra">
          <summary>Añadir más datos <span>(opcional, ayuda a cotizar mejor)</span></summary>
          <div className="form-grid">
            <label htmlFor={`${uid}-cantidad`}>Cantidad
              <input id={`${uid}-cantidad`} value={form.cantidad} onChange={poner('cantidad')} placeholder="15, o «entre 10 y 20»" maxLength={LIMITES.cantidad} />
            </label>
            <label htmlFor={`${uid}-plazo`}>¿Para cuándo?
              <input id={`${uid}-plazo`} value={form.plazo} onChange={poner('plazo')} placeholder="Esta semana, en enero…" maxLength={LIMITES.plazo} />
            </label>
            <label htmlFor={`${uid}-empresa`}>Empresa
              <input id={`${uid}-empresa`} value={form.empresa} onChange={poner('empresa')} placeholder="Nombre de tu empresa" maxLength={LIMITES.empresa} />
            </label>
            <label htmlFor={`${uid}-rnc`}>RNC
              <input id={`${uid}-rnc`} value={form.rnc} onChange={poner('rnc')} placeholder="Para facturar con comprobante" inputMode="numeric" maxLength={LIMITES.rnc} />
            </label>
            <label htmlFor={`${uid}-correo`}>Correo
              <input id={`${uid}-correo`} type="email" value={form.correo} onChange={poner('correo')} placeholder="tucorreo@ejemplo.com" maxLength={LIMITES.correo} />
            </label>
          </div>
        </details>

        {error && <p className="checkout-error" role="alert">{error.mensaje}</p>}

        <div className="checkout-actions">
          <button type="button" className="btn-secondary" onClick={onClose} disabled={enviando}>Cancelar</button>
          <button type="submit" className="btn-primary" disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar solicitud'}</button>
        </div>
        <p className="checkout-done-hint">No es una compra: no te cobramos nada ni apartamos inventario. Solo te mandamos los precios.</p>
      </form>
    </div>
  );
}
