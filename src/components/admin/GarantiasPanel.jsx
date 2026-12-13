import { useCallback, useEffect, useMemo, useState } from 'react';
import { IconoEscudo, IconoRefrescar } from '../Iconos';
import { mensajeDeFallo } from '../../lib/errorApi';
import { hoyISO } from '../../lib/cotizacion';
import { garantiasDeFacturas, describirRestante, ETIQUETAS_ESTADO } from '../../lib/garantia';

const RUTA = '/api/orders?recurso=facturas';
const fechaCorta = (iso) => { const [a, m, d] = String(iso || '').split('-'); return a ? `${d}/${m}/${a}` : ''; };
const plano = (v) => String(v == null ? '' : v).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

const FILTROS = [
  { valor: '', nombre: 'Todas' },
  { valor: 'por-vencer', nombre: 'Por vencer' },
  { valor: 'vigente', nombre: 'En garantía' },
  { valor: 'vencida', nombre: 'Vencidas' },
];

// Las garantías de todo lo facturado.
//
// NO HAY UN ALMACÉN DE GARANTÍAS. Una garantía es un renglón de una factura mirado desde otro
// ángulo: el texto de la garantía y la fecha del papel ya están guardados, y de ahí sale la
// cuenta. Guardarlas aparte sería tener dos verdades sobre la misma venta y un día dirían cosas
// distintas.
// `clienteId` la deja solo con las de un cliente y `compacto` le quita la cabecera y las cifras:
// así la misma pantalla sirve dentro de la ficha de un cliente sin ser un panel dentro de otro.
export default function GarantiasPanel({ adminToken, showToast, clienteId, titulo, compacto }) {
  const [facturas, setFacturas] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [filtro, setFiltro] = useState('');
  const headers = useMemo(() => ({ Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' }), [adminToken]);

  const cargar = useCallback(async () => {
    setCargando(true);
    try {
      const r = await fetch(RUTA, { headers });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mensajeDeFallo(r, data, 'No se pudieron cargar las garantías.'));
      setError('');
      setFacturas(data.facturas || []);
    } catch (e) { setError(e.message); showToast?.(e.message); } finally { setCargando(false); }
  }, [headers, showToast]);

  // Sincronizar con algo de fuera al montar es el caso que la propia regla exime.
  // eslint-disable-next-line react/set-state-in-effect
  useEffect(() => { cargar(); }, [cargar]);

  const todas = useMemo(() => {
    const filas = garantiasDeFacturas(facturas, hoyISO());
    // Dentro de la ficha de un cliente solo salen las suyas. El enlace es por clienteId, que es
    // lo único fiable: dos clientes pueden llamarse igual.
    return clienteId ? filas.filter((g) => g.clienteId === clienteId) : filas;
  }, [facturas, clienteId]);

  const visibles = useMemo(() => {
    const q = plano(busqueda).trim();
    return todas.filter((g) => {
      if (filtro && g.estado !== filtro) return false;
      if (!q) return true;
      return plano(`${g.cliente} ${g.descripcion} ${g.serie} ${g.numero}`).includes(q);
    });
  }, [todas, busqueda, filtro]);

  const cuenta = (estado) => todas.filter((g) => g.estado === estado).length;

  return (
    <div className="orders-panel">
      {compacto ? (
        <h3 className="subsection-title">{titulo || 'Garantías'}</h3>
      ) : (
        <>
          <div className="panel-head">
            <div>
              <span className="section-kicker">POSVENTA</span>
              <h2>{titulo || 'Garantías'}</h2>
              <p className="admin-subtitle">Lo que sigue en garantía de todo lo que has facturado. Se cuenta desde la fecha de cada factura.</p>
            </div>
            <button className="btn-secondary refresh-btn" onClick={cargar}><IconoRefrescar size={14} /> Actualizar</button>
          </div>

          <div className="orders-stats">
            <div className="stat-card"><span>Con garantía</span><strong>{todas.length}</strong></div>
            <div className="stat-card"><span>Por vencer</span><strong>{cuenta('por-vencer')}</strong></div>
            <div className="stat-card"><span>En garantía</span><strong>{cuenta('vigente')}</strong></div>
            <div className="stat-card"><span>Vencidas</span><strong>{cuenta('vencida')}</strong></div>
          </div>
        </>
      )}

      <div className="orders-toolbar">
        <div className="orders-search">
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><circle cx="11" cy="11" r="7" /><path d="m20 20-4-4" /></svg>
          <input value={busqueda} onChange={(e) => setBusqueda(e.target.value)} aria-label="Buscar garantías" placeholder="Buscar por cliente, producto o número de serie…" />
          <button type="button" className="search-clear" aria-label="Limpiar búsqueda" onClick={() => setBusqueda('')} style={{ visibility: busqueda ? 'visible' : 'hidden' }}>✕</button>
        </div>
        <select className="order-filter" aria-label="Filtrar por estado" value={filtro} onChange={(e) => setFiltro(e.target.value)}>
          {FILTROS.map((f) => <option key={f.valor} value={f.valor}>{f.nombre}</option>)}
        </select>
      </div>

      {error ? (
        <div className="orders-error"><div className="error-icon">!</div><h3>Garantías no disponibles</h3><p>{error}</p><button className="btn-secondary" onClick={cargar}>Reintentar</button></div>
      ) : cargando ? (
        <div className="empty-state" style={{ padding: 30 }}><p>Cargando garantías…</p></div>
      ) : visibles.length === 0 ? (
        <div className="empty-state orders-empty">
          <div className="glyph"><IconoEscudo size={34} /></div>
          <h3>{todas.length === 0 ? 'Todavía no hay nada en garantía' : 'Nada coincide'}</h3>
          <p>{todas.length === 0
            ? 'Cuando factures algo que tenga garantía escrita, aparecerá aquí con la fecha hasta la que responde.'
            : 'Prueba con otro nombre, otro producto o quita el filtro.'}</p>
        </div>
      ) : (
        <div className="garantia-tarjetas">
          {visibles.map((g) => (
            <div className={`garantia-tarjeta garantia-${g.estado}`} key={g.clave}>
              <strong>{g.descripcion}</strong>
              {g.serie ? <span className="garantia-serie mono">Serie {g.serie}</span> : <span className="garantia-serie mono" style={{ opacity: 0.55 }}>Sin número de serie</span>}
              <span className="garantia-quien">{g.cliente} · Factura {g.numero} del {fechaCorta(g.fecha)}</span>
              <div className="garantia-cuando">
                <span>{ETIQUETAS_ESTADO[g.estado]}</span>
                {g.vence && <small>hasta el {fechaCorta(g.vence)}, {describirRestante(g.dias)}</small>}
                {g.estado === 'desconocida' && g.texto && <small>dice «{g.texto}»</small>}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
