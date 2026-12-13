import { useId } from 'react';
import { nuevaLinea, cuentasDeLinea, MAX_LINEAS, MAX_GARANTIA } from '../../lib/cotizacion';

const money = (n, moneda = 'RD$') => `${moneda} ${Number(n || 0).toLocaleString('es-DO', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// Los renglones del papel. A diferencia de los de una orden, la descripcion SE ESCRIBE: media
// cotizacion de un revendedor son cosas que no estan publicadas —un servicio, un plan mensual,
// un equipo que todavia hay que ir a comprar—. El desplegable del catalogo es un atajo para
// rellenar un renglon, no la unica forma de tener uno.
export default function RenglonesDocumento({ lineas, catalogo, moneda, tasaItbis, itbisIncluido, onChange, showToast }) {
  const uid = useId();
  const agregar = (linea) => {
    if (lineas.length >= MAX_LINEAS) return showToast(`Una cotización admite hasta ${MAX_LINEAS} renglones.`);
    onChange([...lineas, linea]);
  };
  const delCatalogo = (valor) => {
    if (!valor) return;
    const [id, varianteId] = String(valor).split('::');
    const p = catalogo.find((item) => item.id === id);
    if (!p) return;
    const variante = varianteId ? (p.variants || []).find((v) => v.id === varianteId) : null;
    if (varianteId && !variante) return;
    agregar({
      descripcion: variante ? `${p.name} · ${variante.label}` : p.name,
      detalle: '',
      // La garantia del producto entra como DATO del renglon, no metida en la linea de detalle
      // como estaba antes. Se sigue imprimiendo igual; la diferencia es que ahora se le pueden
      // restar fechas y decir cuanto le queda.
      ...(p.warranty ? { garantia: p.warranty } : {}),
      cantidad: 1,
      itbis: tasaItbis > 0,
      // El precio se COPIA. Si mañana sube, esta cotizacion sigue diciendo lo que se prometio.
      precio: Number(variante ? variante.price : p.price) || 0,
      productId: p.id,
      ...(variante ? { variantId: variante.id } : {}),
    });
  };
  const cambiar = (indice, campo, valor) => onChange(lineas.map((l, i) => {
    if (i !== indice) return l;
    if (campo === 'descripcion') return { ...l, descripcion: valor };
    if (campo === 'detalle') return { ...l, detalle: valor };
    if (campo === 'garantia') return { ...l, garantia: valor };
    if (campo === 'serie') return { ...l, serie: valor };
    if (campo === 'itbis') return { ...l, itbis: valor };
    if (campo === 'cantidad') return { ...l, cantidad: Math.max(1, Math.floor(Number(valor) || 1)) };
    return { ...l, precio: Math.max(0, Number(valor) || 0) };
  }));

  return (
    <div>
      <div className="order-product-picker cotizacion-picker">
        <label htmlFor={`${uid}-cat`}>Traer del catálogo
          <select id={`${uid}-cat`} defaultValue="" onChange={(e) => { delCatalogo(e.target.value); e.target.value = ''; }}>
            <option value="">Seleccionar producto…</option>
            {catalogo.flatMap((p) => (Array.isArray(p.variants) && p.variants.length
              ? p.variants.map((v) => <option key={`${p.id}::${v.id}`} value={`${p.id}::${v.id}`}>{p.name} · {v.label} — {money(v.price, moneda)}</option>)
              : [<option key={p.id} value={`${p.id}::`}>{p.name} — {money(p.price, moneda)}</option>]))}
          </select>
        </label>
        <button type="button" className="btn-secondary" onClick={() => agregar(nuevaLinea({ itbis: tasaItbis > 0 }))}>+ Renglón en blanco</button>
      </div>
      {lineas.length === 0
        ? <div className="empty-state" style={{ padding: 20 }}><p>Esta cotización no tiene renglones todavía.</p></div>
        : <div className="order-product-lines">{lineas.map((linea, i) => (
          <div className="order-product-line" key={`linea-${i}`}>
            <label htmlFor={`${uid}-${i}-desc`}>Descripción
              <input id={`${uid}-${i}-desc`} value={linea.descripcion} placeholder="Laptop, servicio, plan mensual…" onChange={(e) => cambiar(i, 'descripcion', e.target.value)} />
            </label>
            <label htmlFor={`${uid}-${i}-cant`}>Cantidad
              <input id={`${uid}-${i}-cant`} type="number" min="1" value={linea.cantidad} onChange={(e) => cambiar(i, 'cantidad', e.target.value)} />
            </label>
            <label htmlFor={`${uid}-${i}-precio`}>Precio
              <input id={`${uid}-${i}-precio`} type="number" min="0" step="0.01" value={linea.precio} onChange={(e) => cambiar(i, 'precio', e.target.value)} />
            </label>
            <label htmlFor={`${uid}-${i}-total`}>Total
              <input id={`${uid}-${i}-total`} value={money(cuentasDeLinea(linea, tasaItbis, itbisIncluido).valor, moneda)} readOnly />
            </label>
            <button type="button" className="icon-btn danger-icon" title="Quitar renglón" aria-label={`Quitar el renglón ${i + 1}`} onClick={() => onChange(lineas.filter((_, j) => j !== i))}>✕</button>
            {/* La linea pequeña que va debajo del concepto en el papel: "Plazo: 1 año",
                "Garantía 6 meses". Es la condicion que convierte un precio suelto en algo que
                el cliente entiende, y por eso tiene sitio propio y no se mete en el nombre. */}
            <label className="linea-detalle" htmlFor={`${uid}-${i}-detalle`}>Detalle (sale en letra pequeña debajo)
              <input id={`${uid}-${i}-detalle`} value={linea.detalle || ''} placeholder="Plazo de entrega, qué incluye…" onChange={(e) => cambiar(i, 'detalle', e.target.value)} />
            </label>
            {/* La garantia va aparte del detalle porque es lo unico de aqui que se puede contar:
                de este texto y de la fecha de la factura sale cuanto le queda. El numero de
                serie no se pide aqui —en una cotizacion todavia no hay un aparato con numero—,
                se escribe al corregir la factura. */}
            <label className="linea-garantia" htmlFor={`${uid}-${i}-gar`}>Garantía
              <input id={`${uid}-${i}-gar`} value={linea.garantia || ''} maxLength={MAX_GARANTIA} placeholder="6 meses, 1 año, Sin garantía…" onChange={(e) => cambiar(i, 'garantia', e.target.value)} />
            </label>
            {tasaItbis > 0 && (
              <label className="linea-itbis" htmlFor={`${uid}-${i}-itbis`}>
                <input id={`${uid}-${i}-itbis`} type="checkbox" checked={Boolean(linea.itbis)} onChange={(e) => cambiar(i, 'itbis', e.target.checked)} />
                <span>Cobra ITBIS</span>
              </label>
            )}
          </div>
        ))}</div>}
    </div>
  );
}
