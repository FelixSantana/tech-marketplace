import { useMemo, useState } from 'react';
import { NIVELES_DE_ESTADO } from '../../lib/vitrina';
import { pendientesDeRepaso, cambiosDeRepaso, cuentaDeRepaso, MAX_DESCRIPCION } from '../../lib/repaso';

// Llenar de corrido lo que le falta al catálogo, en vez de abrir el formulario de cada
// producto. Solo salen los productos a los que les falta algo, y solo el campo que les falta.
export default function RepasoRapido({ products, saveCatalog, adminToken, showToast }) {
  const pendientes = useMemo(() => pendientesDeRepaso(products), [products]);
  const cuenta = useMemo(() => cuentaDeRepaso(products), [products]);
  const [tecleado, setTecleado] = useState({});
  const [guardando, setGuardando] = useState(false);
  const [abierto, setAbierto] = useState(false);

  const escribir = (id, campo, valor) => setTecleado((antes) => ({
    ...antes, [id]: { ...(antes[id] || {}), [campo]: valor },
  }));

  const listos = useMemo(() => cambiosDeRepaso(products, tecleado), [products, tecleado]);

  const guardar = async () => {
    if (!listos.size || guardando) return;
    setGuardando(true);
    // Sobre el catálogo fresco: esto no pisa un precio o un stock que haya cambiado mientras
    // el dueño escribía, que con esta pantalla puede ser un buen rato.
    const ok = await saveCatalog(adminToken, (fresco) => ({
      products: fresco.products.map((p) => (listos.has(p.id) ? { ...p, ...listos.get(p.id) } : p)),
    }));
    if (ok) {
      showToast(`Listo: ${listos.size} producto${listos.size === 1 ? '' : 's'} al día.`);
      setTecleado({});
    } else {
      showToast('No se pudo guardar. Verifica tu sesión y vuelve a intentarlo.');
    }
    setGuardando(false);
  };

  if (!pendientes.length) {
    return (
      <div className="migrate-box hecho">
        <div><strong>Fichas completas</strong><span>Todos tus productos tienen descripción y estado.</span></div>
      </div>
    );
  }

  const resumen = [
    cuenta.descripcion ? `${cuenta.descripcion} sin descripción` : '',
    cuenta.estado ? `${cuenta.estado} sin estado` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="migrate-box repaso-box">
      <div>
        <strong>Fichas a medias</strong>
        <span>
          {resumen}. Un producto sin estado declarado se lee como nuevo, y eso en un equipo
          usado es una promesa que no hiciste. Aquí los llenas de corrido, sin abrir uno por uno.
        </span>

        {abierto && (
          <div className="repaso-lista">
            {pendientes.map((p) => (
              <div className="repaso-fila" key={p.id}>
                <div className="repaso-nombre" title={p.nombre}>
                  {p.nombre}
                  {p.servicio && <em> · servicio</em>}
                </div>
                {p.falta.estado ? (
                  <select
                    className="repaso-estado"
                    value={(tecleado[p.id] || {}).estado || ''}
                    onChange={(e) => escribir(p.id, 'estado', e.target.value)}
                  >
                    <option value="">Estado…</option>
                    {NIVELES_DE_ESTADO.map((n) => <option key={n.valor} value={n.valor}>{n.nombre}</option>)}
                  </select>
                ) : <span className="repaso-ya">{p.servicio ? '—' : 'estado ✓'}</span>}
                {p.falta.descripcion ? (
                  <textarea
                    className="repaso-desc"
                    rows={2}
                    maxLength={MAX_DESCRIPCION}
                    placeholder="Qué es, para quién, qué trae…"
                    value={(tecleado[p.id] || {}).descripcion || ''}
                    onChange={(e) => escribir(p.id, 'descripcion', e.target.value)}
                  />
                ) : <span className="repaso-ya">descripción ✓</span>}
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="repaso-acciones">
        <button type="button" className="btn-secondary" onClick={() => setAbierto((v) => !v)}>
          {abierto ? 'Cerrar' : `Repasar ${pendientes.length}`}
        </button>
        {abierto && (
          <button type="button" className="btn-primary" onClick={guardar} disabled={guardando || !listos.size}>
            {guardando ? 'Guardando…' : `Guardar ${listos.size}`}
          </button>
        )}
      </div>
    </div>
  );
}
