import { useId, useState, useEffect } from 'react';
import { getStockQty, getProductImages, getVariants } from '../../hooks/useCatalog';
import VariantTable from './VariantTable';
import { compressImage, EMOJI_GRUPOS } from '../../lib/utils';
import { limpiarEstado, contarDestacados, esDestacado } from '../../lib/vitrina';
import { limpiarIdentificadores, avisoDeGtin, MAX_MARCA, MAX_MODELO } from '../../lib/identificadores';
import VitrinaFields from './VitrinaFields';
import { PLAZO_POR_DEFECTO, MAX_PLAZO } from '../../lib/vitrina';
import { uploadImage } from '../../lib/uploadImage';
import { IconoEtiqueta, IconoControles, IconoEstrella } from '../Iconos';
import ImportarProducto from './ImportarProducto';
import { categoriaPropuesta, origenDeLaPropuesta } from '../../lib/clasificar';

const MAX_IMAGES = 6;

// El campo tenía min="0", pero eso solo colorea el borde: tecleando -500 el estado guardaba
// -500. El servidor lo convertía en 0 sin decir nada, y 0 ahora significa "precio a
// consultar": el dueño se iba creyendo que había puesto un precio. Se corta en el campo.
const noNegativo = (v) => (String(v).trim() === '' ? '' : String(Math.max(0, Number(v) || 0)));

export default function ProductForm({ editingProduct, productos, categories, setCategories, settings, onSave, onCancel, saveCatalog, adminToken, showToast }) {
  const [images, setImages] = useState(() => (editingProduct ? getProductImages(editingProduct).slice() : []));
  const [primaryIdx, setPrimaryIdx] = useState(() => editingProduct && typeof editingProduct.primaryImage === 'number' ? editingProduct.primaryImage : 0);
  const [name, setName] = useState(editingProduct?.name || '');
  const [price, setPrice] = useState(editingProduct?.price ?? '');
  const [stockQty, setStockQty] = useState(editingProduct ? getStockQty(editingProduct) : 1);
  const [category, setCategory] = useState(editingProduct?.category || '');
  // Que categoria propuso el importador y de donde la saco. Se guarda para poder decirselo al
  // dueño: una categoria que aparece sola en un formulario, sin explicacion, parece un dato
  // suyo de antes y no se revisa.
  const [propuesta, setPropuesta] = useState(null);
  const [warranty, setWarranty] = useState(editingProduct?.warranty || '');
  const [marca, setMarca] = useState(editingProduct?.marca || '');
  const [modelo, setModelo] = useState(editingProduct?.modelo || '');
  const [gtin, setGtin] = useState(editingProduct?.gtin || '');
  const [esServicio, setEsServicio] = useState(Boolean(editingProduct?.esServicio));
  const [estadoNivel, setEstadoNivel] = useState(editingProduct?.estado?.nivel || '');
  const [estadoNota, setEstadoNota] = useState(editingProduct?.estado?.nota || '');
  const [precioAntes, setPrecioAntes] = useState(editingProduct?.precioAntes ?? '');
  const [destacado, setDestacado] = useState(esDestacado(editingProduct));
  const [porEncargo, setPorEncargo] = useState(Boolean(editingProduct?.porEncargo));
  const [plazoEncargo, setPlazoEncargo] = useState(editingProduct?.plazoEncargo || '');
  const [description, setDescription] = useState(editingProduct?.description || '');
  const [showNewCat, setShowNewCat] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatEmoji, setNewCatEmoji] = useState('');
  const [variantAxis, setVariantAxis] = useState(editingProduct?.variantAxis || '');
  const [variants, setVariants] = useState(() => getVariants(editingProduct || {}).map((v) => ({ ...v })));
  const [saving, setSaving] = useState(false);
  // Foto del producto al abrir el formulario, para saber luego que cambio el admin de verdad.
  const [original] = useState(() => (editingProduct ? JSON.parse(JSON.stringify(editingProduct)) : null));
  const uid = useId();
  const conVariantes = variants.length > 0;

  useEffect(() => {
    if (editingProduct?.category && !categories.some((c) => c.name === editingProduct.category)) {
      setCategories((prev) => [...prev, { name: editingProduct.category, emoji: '📦' }]);
    }
  }, [editingProduct, categories, setCategories]);

  const handleImgUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    if (!files.length) return;
    const remaining = MAX_IMAGES - images.length;
    if (remaining <= 0) { showToast(`Máximo ${MAX_IMAGES} fotos por producto`); e.target.value = ''; return; }
    const toProcess = files.slice(0, remaining);
    if (files.length > remaining) showToast(`Solo se agregaron ${remaining} foto(s), máximo ${MAX_IMAGES} por producto`);
    const compressed = [];
    let incrustadas = 0;
    for (const file of toProcess) {
      try {
        const subida = await uploadImage(await compressImage(file), adminToken);
        if (subida.error) { showToast(subida.error); continue; }
        if (subida.incrustada) incrustadas += 1;
        compressed.push(subida.url);
      } catch { showToast('No se pudo procesar una de las imágenes'); }
    }
    setImages((prev) => [...prev, ...compressed]);
    if (incrustadas) showToast('Las fotos quedaron dentro del catálogo: el almacén de imágenes no está disponible.');
    e.target.value = '';
  };

  const deleteImg = (idx) => {
    setImages((prev) => {
      const next = prev.filter((_, i) => i !== idx);
      setPrimaryIdx((p) => (p >= next.length ? Math.max(0, next.length - 1) : p));
      return next;
    });
  };

  const addNewCategory = async () => {
    const trimmed = newCatName.trim();
    if (!trimmed) return showToast('Escribe un nombre para la categoría');
    const emoji = newCatEmoji.trim() || '📦';
    let elegida = trimmed;
    const ok = await saveCatalog(adminToken, (fresco) => {
      const existing = fresco.categories.find((c) => c.name.toLowerCase() === trimmed.toLowerCase());
      elegida = existing ? existing.name : trimmed;
      return { categories: existing ? fresco.categories.map((c) => (c.name === existing.name ? { ...c, emoji } : c)) : [...fresco.categories, { name: trimmed, emoji }] };
    });
    if (!ok) return showToast('No se pudo guardar la categoría.');
    setCategory(elegida);
    setShowNewCat(false); setNewCatName(''); setNewCatEmoji('');
  };

  const handleSubmit = async () => {
    if (!name.trim()) return showToast('Ingresa el nombre del producto');
    if (category === '__new__') return showToast('Termina de crear la categoría o cancélala');
    let limpias = [];
    if (conVariantes) {
      if (!variantAxis.trim()) return showToast('Ponle nombre a la opción (ej. Capacidad)');
      limpias = variants.map((v) => ({ id: v.id, label: String(v.label || '').trim(), price: Number(v.price), stockQty: Math.floor(Number(v.stockQty)) }));
      if (limpias.some((v) => !v.label)) return showToast('Cada opción necesita un nombre');
      if (limpias.some((v) => isNaN(v.price) || v.price < 0)) return showToast('Cada opción necesita un precio válido');
      if (limpias.some((v) => isNaN(v.stockQty) || v.stockQty < 0)) return showToast('Cada opción necesita un stock válido');
      const etiquetas = limpias.map((v) => v.label.toLowerCase());
      if (new Set(etiquetas).size !== etiquetas.length) return showToast('Hay dos opciones con el mismo nombre');
    } else {
      if (price === '' || isNaN(price) || Number(price) < 0) return showToast('Ingresa un precio válido');
      if (!porEncargo && (stockQty === '' || isNaN(stockQty) || Number(stockQty) < 0)) return showToast('Ingresa una cantidad de stock válida');
    }
    // Con opciones, precio y stock del producto quedan como espejo del minimo y de la suma:
    // asi una version vieja del codigo sigue mostrando algo coherente.
    const data = { name: name.trim(), price: conVariantes ? Math.min(...limpias.map((v) => v.price)) : Number(price), category, warranty: warranty.trim(), ...limpiarIdentificadores({ marca, modelo, gtin: esServicio ? '' : gtin }), esServicio: esServicio === true, description: description.trim(), stockQty: conVariantes ? limpias.reduce((s, v) => s + v.stockQty, 0) : Math.floor(Number(stockQty)), images: images.slice(), primaryImage: images.length ? Math.min(primaryIdx, images.length - 1) : 0, estado: limpiarEstado({ nivel: estadoNivel, nota: estadoNota }), precioAntes: Number(precioAntes) > 0 ? Number(precioAntes) : null, destacado: destacado === true, porEncargo: porEncargo === true, plazoEncargo: porEncargo ? plazoEncargo.trim().slice(0, MAX_PLAZO) : '', ...(conVariantes ? { variantAxis: variantAxis.trim(), variants: limpias } : {}) };
    setSaving(true);
    try { await onSave(data, original); } finally { setSaving(false); }
  };

  // Lo que trae el importador cae en los campos que ya existen, no en un estado aparte: a
  // partir de aquí es un producto como cualquier otro y se edita igual.
  //
  // Solo rellena lo que VIENE. Si el suplidor no publicó el precio, el campo se queda vacío en
  // vez de ponerse a cero: un cero en este catálogo significa "precio a consultar" y se
  // publicaría como tal sin que nadie se diera cuenta.
  const aplicarImportado = (p) => {
    if (p.nombre) setName(p.nombre);
    if (p.precioSugerido > 0) setPrice(String(p.precioSugerido));
    if (p.descripcion) setDescription(p.descripcion);
    if (p.garantia) setWarranty(p.garantia);
    if ((p.fotos || []).length) { setImages(p.fotos.slice(0, MAX_IMAGES)); setPrimaryIdx(0); }
    // LA CATEGORIA. Antes solo se ponia cuando el suplidor llamaba a la suya exactamente igual
    // que esta tienda a la propia, y eso acertaba de casualidad: el suplidor dice "Laptops y
    // Notebooks" y aqui pone "Laptops". Casi todo lo importado caia sin clasificar.
    //
    // Ahora se deduce tambien del nombre del producto. Sigue sin inventar categorias nuevas y
    // sigue callandose cuando no lo sabe: lo que no se puede deducir lo elige el dueño.
    const sugerida = categoriaPropuesta(p.nombre, p.categoriaOrigen, categories);
    if (sugerida) {
      setCategory(sugerida);
      setPropuesta({ valor: sugerida, de: origenDeLaPropuesta(p.nombre, p.categoriaOrigen, categories) });
    } else {
      setPropuesta({ valor: '', de: '' });
    }
  };

  return (
    <div className="product-form">
      {!editingProduct && (
        <ImportarProducto adminToken={adminToken} moneda={settings.currency} showToast={showToast} onImportado={aplicarImportado} />
      )}
      <div className="form-section-title"><span className="section-icon"><IconoEtiqueta /></span><div><h3>Información del producto</h3><p>Completa los datos que verá el cliente.</p></div></div>
      <div className="field">
        <label htmlFor={`${uid}-photos`}>Fotos del producto</label>
        <div className="img-thumbs">
          {images.map((img, idx) => <div className={`img-thumb ${idx === primaryIdx ? 'primary' : ''}`} key={idx}><img src={img} alt="" /><button type="button" className="thumb-star" title="Marcar como principal" onClick={() => setPrimaryIdx(idx)}>★</button><button type="button" className="thumb-del" title="Eliminar" onClick={() => deleteImg(idx)}>✕</button></div>)}
          {images.length < MAX_IMAGES && <label className="img-thumb-add">+<input id={`${uid}-photos`} type="file" accept="image/*" multiple style={{ display: 'none' }} onChange={handleImgUpload} /></label>}
        </div>
        <div className="hint">Hasta {MAX_IMAGES} fotos. La estrella define la imagen principal.</div>
      </div>
      <div className="field"><label htmlFor={`${uid}-name`}>Nombre del producto</label><input id={`${uid}-name`} type="text" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Audífonos Bluetooth X200" /></div>
      <div className="field-row"><div className="field"><label htmlFor={`${uid}-price`}>Precio ({settings.currency})</label><input id={`${uid}-price`} type="number" min="0" placeholder="0" value={conVariantes ? Math.min(...variants.map((v) => Number(v.price) || 0)) : price} onChange={(e) => setPrice(noNegativo(e.target.value))} disabled={conVariantes} /></div><div className="field"><label htmlFor={`${uid}-stock`}>Cantidad en stock</label><input id={`${uid}-stock`} type="number" min="0" step="1" placeholder="0" value={conVariantes ? variants.reduce((s, v) => s + (Math.floor(Number(v.stockQty)) || 0), 0) : stockQty} onChange={(e) => setStockQty(noNegativo(e.target.value))} disabled={conVariantes} /></div></div>
      {conVariantes && <div className="hint">Los calcula la tabla de opciones de abajo.</div>}
      <div className="form-section-title" style={{ marginTop: 18 }}><span className="section-icon"><IconoControles /></span><div><h3>Opciones del producto</h3><p>Para vender el mismo producto en varias configuraciones, cada una con su precio y su inventario.</p></div></div>
      <VariantTable axis={variantAxis} setAxis={setVariantAxis} variants={variants} setVariants={setVariants} currency={settings.currency} />
      <div className="field"><label htmlFor={`${uid}-category`}>Categoría</label><select id={`${uid}-category`} value={category} onChange={(e) => { const v = e.target.value; setCategory(v); setShowNewCat(v === '__new__'); }}><option value="" disabled={!!category}>Selecciona una categoría</option>{categories.map((c) => <option key={c.name} value={c.name}>{c.emoji} {c.name}</option>)}<option value="__new__">+ Crear categoría</option></select>{propuesta && (propuesta.valor && propuesta.valor === category
          ? <div className="hint hint-ok">La eligió el importador {propuesta.de === 'suplidor' ? 'por la categoría del suplidor' : 'por el nombre del producto'}. Cámbiala si no es esa.</div>
          : !propuesta.valor && !category ? <div className="hint hint-aviso">El importador no supo en cuál va. Elígela tú.</div> : null)}{showNewCat && <div className="new-category-box"><input type="text" aria-label="Nombre de la nueva categoría" placeholder="Nombre de la nueva categoría" value={newCatName} onChange={(e) => setNewCatName(e.target.value)} /><div className="field-row"><input type="text" aria-label="Emoji de la nueva categoría" placeholder="📦" maxLength={4} value={newCatEmoji} onChange={(e) => setNewCatEmoji(e.target.value)} /><div className="hint">Puedes elegir un emoji o dejarlo vacío.</div></div><div className="emoji-grupos">{EMOJI_GRUPOS.map((g) => <div className="emoji-grupo" key={g.titulo}><span>{g.titulo}</span><div className="emoji-picks">{g.emojis.map((e) => <button type="button" className={`emoji-pick ${newCatEmoji === e ? 'activo' : ''}`} key={e} aria-label={`Usar el emoji ${e}`} aria-pressed={newCatEmoji === e} onClick={() => setNewCatEmoji(e)}>{e}</button>)}</div></div>)}</div><div className="form-actions"><button type="button" className="btn-secondary" onClick={() => { setShowNewCat(false); setCategory(''); setNewCatName(''); setNewCatEmoji(''); }}>Cancelar</button><button type="button" className="btn-primary" onClick={addNewCategory}>Guardar categoría</button></div></div>}</div>
      <div className="field warranty-field"><label htmlFor={`${uid}-warranty`}>Garantía</label><div className="input-with-icon"><span>✓</span><input id={`${uid}-warranty`} type="text" value={warranty} onChange={(e) => setWarranty(e.target.value)} placeholder="Ej. 6 meses, 1 año, Sin garantía" /></div><div className="hint">Esta información aparecerá en la tarjeta del producto.</div></div>
      {/* Lo que Google pide para que el producto pueda salir en los resultados de compras.
          No se enseña en la tienda: va solo en el schema. Los tres son opcionales, y es a
          proposito —de los 50 productos de esta tienda, muchos no tienen codigo de barras—,
          pero cada uno que se llene es un producto mas que puede aparecer. */}
      <div className="field-row">
        <div className="field"><label htmlFor={`${uid}-marca`}>Marca</label><input id={`${uid}-marca`} type="text" maxLength={MAX_MARCA} value={marca} onChange={(e) => setMarca(e.target.value)} placeholder="Ej. Dell, HP, Fantech" /><div className="hint">La del fabricante, no la de la tienda.</div></div>
        <div className="field"><label htmlFor={`${uid}-modelo`}>Modelo</label><input id={`${uid}-modelo`} type="text" maxLength={MAX_MODELO} value={modelo} onChange={(e) => setModelo(e.target.value)} placeholder="Ej. LM22-A200Y" /><div className="hint">El código del fabricante, si lo trae.</div></div>
      </div>
      {/* Un servicio no tiene código de barras, ni está "nuevo", ni hay tres en el almacén.
          Marcándolo aquí, Google deja de pedirle esos tres datos y se le declara como lo que
          es. En la tienda no cambia nada: se sigue pidiendo igual. */}
      <div className="field">
        <label className="campo-casilla" htmlFor={`${uid}-servicio`}>
          <input id={`${uid}-servicio`} type="checkbox" checked={esServicio} onChange={(e) => setEsServicio(e.target.checked)} />
          <span>Esto es un servicio, no un producto físico</span>
        </label>
        <div className="hint">Para mantenimientos, instalaciones, reparaciones o desarrollo. No cambia nada de lo que ve el cliente.</div>
      </div>
      {!esServicio && <div className="field">
        <label htmlFor={`${uid}-gtin`}>Código de barras</label>
        <input id={`${uid}-gtin`} type="text" inputMode="numeric" maxLength={14} value={gtin} onChange={(e) => setGtin(e.target.value)} placeholder="Ej. 4006381333931" aria-describedby={`${uid}-gtin-aviso`} />
        <div className={`hint${avisoDeGtin(gtin) ? ' hint-aviso' : ''}`} id={`${uid}-gtin-aviso`} role={avisoDeGtin(gtin) ? 'alert' : undefined}>
          {avisoDeGtin(gtin) || 'El número que está debajo de las rayas, en la caja. Opcional.'}
        </div>
      </div>}
      <div className="field"><label htmlFor={`${uid}-description`}>Descripción detallada</label><textarea id={`${uid}-description`} style={{ minHeight: 90 }} placeholder="Detalles, color, capacidad, especificaciones, etc." value={description} onChange={(e) => setDescription(e.target.value)} /><div className="hint">Se muestra al abrir el detalle del producto.</div></div>
      {/* Como se presenta en la tienda, separado de lo que describe al producto. Los tres
          campos pueden quedarse vacios y entonces no se dibuja nada: mejor callar que decir
          "sin especificar", que suena a que algo se esconde. */}
      <div className="form-section-title" style={{ marginTop: 18 }}><span className="section-icon"><IconoEstrella /></span><div><h3>Cómo se ve en la tienda</h3><p>Estado del equipo, oferta y si va primero en la portada.</p></div></div>
      {/* Por encargo: no se tiene, se consigue. Es media vida de un revendedor, y hasta ahora
          obligaba a mentir en el stock —poner unidades que no existen— o a publicarlo como
          agotado, que es decirle al cliente que no se moleste. */}
      {!conVariantes && (
        <div className="field">
          <label className="campo-casilla" htmlFor={`${uid}-encargo`}>
            <input id={`${uid}-encargo`} type="checkbox" checked={porEncargo} onChange={(e) => setPorEncargo(e.target.checked)} />
            <span>Este producto va por encargo</span>
          </label>
          <div className="hint">No se agota ni avisa de últimas unidades, y completar una orden suya no descuenta inventario. Se puede pedir igual.</div>
          {porEncargo && (
            <input type="text" style={{ marginTop: 9 }} maxLength={MAX_PLAZO} placeholder={PLAZO_POR_DEFECTO} value={plazoEncargo} onChange={(e) => setPlazoEncargo(e.target.value)} aria-label="Plazo de entrega del encargo" />
          )}
        </div>
      )}

      <VitrinaFields
        estadoNivel={estadoNivel} setEstadoNivel={setEstadoNivel}
        estadoNota={estadoNota} setEstadoNota={setEstadoNota}
        precioAntes={precioAntes} setPrecioAntes={setPrecioAntes}
        precio={conVariantes ? Math.min(...variants.map((v) => Number(v.price) || 0), Infinity) : price}
        destacado={destacado} setDestacado={setDestacado}
        destacadosUsados={contarDestacados((productos || []).filter((p) => p.id !== editingProduct?.id))}
        moneda={settings.currency}
      />

      <div className="form-actions product-form-actions"><button className="btn-secondary" onClick={onCancel} disabled={saving}>Cancelar</button><button className="btn-primary" onClick={handleSubmit} disabled={saving}>{saving ? 'Guardando…' : editingProduct ? 'Guardar cambios' : 'Agregar al catálogo'}</button></div>
    </div>
  );
}
