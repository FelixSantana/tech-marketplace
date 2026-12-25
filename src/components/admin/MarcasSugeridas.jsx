import { useMemo, useState } from 'react';
import { propuestasDeMarca } from '../../lib/marcas';

// Propone la marca de cada producto leyéndola del nombre que el dueño ya escribió, y la aplica
// a las que él acepte. No escribe nada sin que las vea: una marca equivocada en los datos
// estructurados le dice algo falso a Google y al comprador sobre quién fabricó el aparato.
export default function MarcasSugeridas({ products, saveCatalog, adminToken, showToast }) {
  const { propuestas, sinMarca } = useMemo(() => propuestasDeMarca(products), [products]);
  const [quitadas, setQuitadas] = useState(() => new Set());
  const [guardando, setGuardando] = useState(false);
  const [verSinMarca, setVerSinMarca] = useState(false);

  const elegidas = propuestas.filter((p) => !quitadas.has(p.id));

  const alternar = (id) => setQuitadas((antes) => {
    const ahora = new Set(antes);
    if (ahora.has(id)) ahora.delete(id); else ahora.add(id);
    return ahora;
  });

  const aplicar = async () => {
    if (!elegidas.length || guardando) return;
    setGuardando(true);
    const porId = new Map(elegidas.map((p) => [p.id, p.marca]));
    // Se aplica sobre el catálogo fresco, no sobre el que tiene abierto el panel: así esto no
    // pisa un precio o un stock que haya cambiado mientras miraba la lista.
    const ok = await saveCatalog(adminToken, (fresco) => ({
      products: fresco.products.map((p) => (porId.has(p.id) && !String(p.marca || '').trim()
        ? { ...p, marca: porId.get(p.id) }
        : p)),
    }));
    showToast(ok
      ? `Listo: ${elegidas.length} marca${elegidas.length === 1 ? '' : 's'} guardada${elegidas.length === 1 ? '' : 's'}.`
      : 'No se pudieron guardar. Verifica tu sesión y vuelve a intentarlo.');
    setGuardando(false);
  };

  if (!propuestas.length) {
    return (
      <div className="migrate-box hecho">
        <div>
          <strong>Marcas</strong>
          <span>
            {sinMarca.length
              ? `No hay ninguna marca que se pueda leer del nombre. Quedan ${sinMarca.length} productos sin marca, y son los que no la tienen escrita: cables, surtidos y genéricos.`
              : 'Todos tus productos tienen marca.'}
          </span>
        </div>
      </div>
    );
  }

  return (
    <div className="migrate-box marcas-box">
      <div>
        <strong>Marcas que se leen en el nombre</strong>
        <span>
          Google avisa de los productos sin marca. Estas {propuestas.length} están escritas en el
          propio nombre del producto. Míralas y desmarca las que no cuadren.
        </span>

        <div className="marcas-lista">
          {propuestas.map((p) => (
            <label className="marca-fila" key={p.id}>
              <input type="checkbox" checked={!quitadas.has(p.id)} onChange={() => alternar(p.id)} />
              <span className="marca-valor">{p.marca}</span>
              <span className="marca-nombre">{p.nombre}</span>
            </label>
          ))}
        </div>

        {/* Lo que NO se propone es tan importante como lo que sí: que el dueño vea que a un
            cable genérico o a un "DELL/HP" no se le inventó un fabricante. */}
        {sinMarca.length > 0 && (
          <>
            <button type="button" className="link-btn" onClick={() => setVerSinMarca((v) => !v)}>
              {verSinMarca ? 'Ocultar' : `Ver los ${sinMarca.length} que se quedan sin marca`}
            </button>
            {verSinMarca && (
              <div className="marcas-lista sin-marca">
                <p className="hint">No tienen una marca sola que leer: son cables, surtidos o
                  productos de varios fabricantes. Si alguno sí la tiene, escríbesela a mano.</p>
                {sinMarca.map((p) => <div className="marca-fila" key={p.id}><span className="marca-nombre">{p.nombre}</span></div>)}
              </div>
            )}
          </>
        )}
      </div>
      <button className="btn-secondary" onClick={aplicar} disabled={guardando || !elegidas.length}>
        {guardando ? 'Guardando…' : `Guardar ${elegidas.length}`}
      </button>
    </div>
  );
}
