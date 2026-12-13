import { useMemo, useState } from 'react';
import { IconoPersona, IconoRefrescar } from '../Iconos';
import { useClientes } from '../../hooks/useClientes';
import { buscarClientes, rncVisible, MAX_CLIENTES } from '../../lib/clientes';
import ClienteForm from './ClienteForm';
import GarantiasPanel from './GarantiasPanel';

// La agenda. Sirve para dos cosas: tener los datos escritos una sola vez, y poder buscar a quién
// le vendiste algo sin abrir las facturas una por una.
export default function ClientesPanel({ adminToken, showToast }) {
  const { clientes, cargando, error, cargar, crear, actualizar, eliminar } = useClientes(adminToken, showToast);
  const [busqueda, setBusqueda] = useState('');
  const [editando, setEditando] = useState(null); // null | 'nuevo' | id
  const [ocupado, setOcupado] = useState(false);

  const visibles = useMemo(() => buscarClientes(clientes, busqueda), [clientes, busqueda]);
  const enEdicion = editando && editando !== 'nuevo' ? clientes.find((c) => c.id === editando) : null;
  const conRnc = clientes.filter((c) => c.rnc).length;

  const guardar = async (datos) => {
    setOcupado(true);
    const guardado = editando === 'nuevo' ? await crear(datos) : await actualizar({ ...datos, id: editando });
    setOcupado(false);
    if (guardado) { showToast(editando === 'nuevo' ? 'Cliente guardado' : 'Cliente actualizado'); setEditando(null); }
  };

  // Borrar no toca los papeles ya emitidos: la factura lleva los datos copiados dentro. Se dice
  // en el aviso para que nadie crea que está borrando su historial de ventas.
  const borrar = async (c) => {
    if (!confirm(`¿Quitar a ${c.nombre} de la agenda?\n\nLas cotizaciones y facturas que ya le hiciste no cambian: llevan sus datos escritos dentro.`)) return;
    setOcupado(true);
    const ok = await eliminar(c.id);
    setOcupado(false);
    if (ok) showToast('Cliente eliminado');
  };

  if (editando) {
    return (
      <div>
        <div className="panel-head">
          <div>
            <span className="section-kicker">CLIENTES</span>
            <h2>{editando === 'nuevo' ? 'Nuevo cliente' : enEdicion?.nombre || 'Cliente'}</h2>
          </div>
          <button className="icon-btn" aria-label="Cerrar" onClick={() => setEditando(null)}>✕</button>
        </div>
        <ClienteForm
          key={editando}
          inicial={enEdicion || undefined}
          clientes={clientes}
          ocupado={ocupado}
          onGuardar={guardar}
          onCancelar={() => setEditando(null)}
          textoGuardar={editando === 'nuevo' ? 'Guardar cliente' : 'Guardar cambios'}
        />
        {/* Lo que este cliente tiene en garantía, en su propia ficha: es lo primero que hace
            falta saber cuando llama diciendo que algo se le dañó. En un cliente recién creado
            no hay nada que enseñar todavía. */}
        {enEdicion && <GarantiasPanel adminToken={adminToken} showToast={showToast} clienteId={enEdicion.id} titulo="Lo que tiene en garantía" compacto />}
      </div>
    );
  }

  return (
    <div className="orders-panel">
      <div className="panel-head">
        <div>
          <span className="section-kicker">VENTAS</span>
          <h2>Clientes</h2>
          <p className="admin-subtitle">Guarda aquí a quién le vendes y sus datos se escriben solos en cada cotización y factura.</p>
        </div>
        <button className="btn-primary" disabled={clientes.length >= MAX_CLIENTES} onClick={() => setEditando('nuevo')}>+ Nuevo cliente</button>
      </div>

      <div className="orders-stats">
        <div className="stat-card"><span>Clientes</span><strong>{clientes.length}</strong></div>
        <div className="stat-card"><span>Con RNC</span><strong>{conRnc}</strong></div>
        <div className="stat-card"><span>Con teléfono</span><strong>{clientes.filter((c) => c.telefono).length}</strong></div>
      </div>

      <div className="orders-toolbar">
        <div className="orders-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} aria-label="Buscar clientes" placeholder="Buscar por nombre, RNC, teléfono o dirección…" />
          <button type="button" className="search-clear" aria-label="Limpiar búsqueda" onClick={() => setBusqueda('')} style={{ visibility: busqueda ? 'visible' : 'hidden' }}>✕</button>
        </div>
        <button className="btn-secondary refresh-btn" onClick={cargar}><IconoRefrescar size={14} /> Actualizar</button>
      </div>

      {error ? (
        <div className="orders-error"><div className="error-icon">!</div><h3>Clientes no disponibles</h3><p>{error}</p><button className="btn-secondary" onClick={cargar}>Reintentar</button></div>
      ) : cargando ? (
        <div className="empty-state" style={{ padding: 30 }}><p>Cargando clientes…</p></div>
      ) : visibles.length === 0 ? (
        <div className="empty-state orders-empty">
          <div className="glyph"><IconoPersona size={34} /></div>
          <h3>{busqueda ? 'No encontramos a nadie' : 'Todavía no tienes clientes guardados'}</h3>
          <p>{busqueda ? 'Prueba con otro nombre, el RNC o el teléfono.' : 'Guarda uno y al cotizar solo tendrás que elegirlo de la lista.'}</p>
        </div>
      ) : (
        <div className="orders-table-wrap">
          <table className="orders-table">
            <thead><tr>{['Cliente', 'RNC o cédula', 'Teléfono', 'Dirección', ''].map((h) => <th key={h}>{h}</th>)}</tr></thead>
            <tbody>{visibles.map((c) => (
              <tr key={c.id}>
                <td><strong>{c.nombre}</strong>{c.correo && <small>{c.correo}</small>}</td>
                <td className="mono">{rncVisible(c.rnc) || '—'}</td>
                <td className="mono">{c.telefono || '—'}</td>
                <td className="order-products-cell">{c.direccion || '—'}</td>
                <td className="order-actions">
                  <button className="btn-secondary" onClick={() => setEditando(c.id)}>Editar</button>
                  <button className="icon-btn danger-icon" title="Quitar de la agenda" aria-label={`Quitar a ${c.nombre} de la agenda`} disabled={ocupado} onClick={() => borrar(c)}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M3 6h18M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2m3 0-1 14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2L4 6" /></svg>
                  </button>
                </td>
              </tr>
            ))}</tbody>
          </table>
        </div>
      )}

      {clientes.length >= MAX_CLIENTES && <p className="hint">Ya tienes {MAX_CLIENTES} clientes, que es el tope. Borra alguno para guardar otro.</p>}
    </div>
  );
}
