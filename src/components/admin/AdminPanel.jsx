import { useEffect, useState } from 'react';
import ProductList from './ProductList';
import ProductForm from './ProductForm';
import SettingsForm from './SettingsForm';
import OrdersPanel from './OrdersPanel';
import CotizacionesPanel from './CotizacionesPanel';
import FacturasPanel from './FacturasPanel';
import ClientesPanel from './ClientesPanel';
import GarantiasPanel from './GarantiasPanel';
import PrintCatalog from './PrintCatalog';
import MigrateImages from './MigrateImages';
import MarcasSugeridas from './MarcasSugeridas';
import RepasoRapido from './RepasoRapido';
import MetricsPanel from './MetricsPanel';
import BarreraDeError from '../BarreraDeError';
import { mergeProductEdit } from '../../lib/catalogMerge';
import { ordenDeLaUrl, limpiarUrl } from '../../lib/avisoRuta';
import { useCerrarConEscape } from '../../hooks/useCerrarConEscape';

export default function AdminPanel({ products, reservas, categories, setCategories, settings, saveCatalog, refreshCatalog, adminToken, authRequest, setAdminToken, onClose, onLogout, showToast }) {
  // Tocar el aviso de un pedido abre el panel con ?orden=<id> en la direccion. Se lee una sola
  // vez, al montar: el aviso sirve para una visita, no es un estado del panel.
  const [ordenDelAviso, setOrdenDelAviso] = useState(() => ordenDeLaUrl(window.location.search));
  useCerrarConEscape(onClose);
  const [tab, setTab] = useState(() => (ordenDeLaUrl(window.location.search) ? 'ordenes' : 'productos'));
  // Y se quita de la direccion enseguida, o recargar volveria a saltar al mismo pedido.
  useEffect(() => { limpiarUrl(window); }, []);
  const [editingId, setEditingId] = useState(null);
  // null | 'clientes' | 'inventario'. Solo se llega aqui con sesion de admin abierta.
  const [printMode, setPrintMode] = useState(null);
  const editingProduct = editingId ? products.find((p) => p.id === editingId) : null;

  const switchTab = (t) => { if (t !== 'agregar') setEditingId(null); if (t !== 'ordenes') setOrdenDelAviso(''); setTab(t); };

  // original: el producto tal como estaba al abrir el formulario. Con el se distingue el stock que
  // el admin cambio del que solo arrastra el formulario y que el servidor pudo haber descontado.
  const handleSaveProduct = async (data, original) => {
    const id = editingId || 'p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const ok = await saveCatalog(adminToken, (fresco) => ({ products: mergeProductEdit(fresco.products, { id, original: editingId ? original : null, data }) }));
    if (ok) {
      showToast(editingId ? 'Producto actualizado correctamente' : 'Producto agregado correctamente');
      setEditingId(null);
      setTab('productos');
      return true;
    }
    showToast('No se pudo guardar el producto. Verifica que tu sesión de administrador siga activa.');
    return false;
  };

  const handleDeleteProduct = async (id) => {
    if (!confirm('¿Eliminar este producto?')) return;
    const ok = await saveCatalog(adminToken, (fresco) => ({ products: fresco.products.filter((p) => p.id !== id) }));
    if (ok) showToast('Producto eliminado');
    else showToast('No se pudo eliminar el producto.');
  };

  const handleSaveSettings = async (updates) => saveCatalog(adminToken, (fresco) => ({ settings: { ...fresco.settings, ...updates } }));

  return (
    <div className="overlay">
      <div className="panel admin-panel" style={{ maxWidth: 1100 }}>
        <div className="panel-head">
          <div><h2>Panel de administración</h2><p className="admin-subtitle">Gestiona productos, pedidos y configuración de tu tienda.</p></div>
          <button className="icon-btn" onClick={onClose} aria-label="Cerrar panel">✕</button>
        </div>
        <div className="tabs">
          <button className={`tab ${tab === 'productos' ? 'active' : ''}`} onClick={() => switchTab('productos')}>Productos</button>
          <button className={`tab ${tab === 'agregar' ? 'active' : ''}`} onClick={() => switchTab('agregar')}>{editingId ? 'Editar' : 'Agregar'}</button>
          <button className={`tab ${tab === 'ordenes' ? 'active' : ''}`} onClick={() => switchTab('ordenes')}>Órdenes</button>
          <button className={`tab ${tab === 'cotizaciones' ? 'active' : ''}`} onClick={() => switchTab('cotizaciones')}>Cotizaciones</button>
          <button className={`tab ${tab === 'facturas' ? 'active' : ''}`} onClick={() => switchTab('facturas')}>Facturas</button>
          <button className={`tab ${tab === 'clientes' ? 'active' : ''}`} onClick={() => switchTab('clientes')}>Clientes</button>
          <button className={`tab ${tab === 'garantias' ? 'active' : ''}`} onClick={() => switchTab('garantias')}>Garantías</button>
          <button className={`tab ${tab === 'metricas' ? 'active' : ''}`} onClick={() => switchTab('metricas')}>Métricas</button>
          <button className={`tab ${tab === 'ajustes' ? 'active' : ''}`} onClick={() => switchTab('ajustes')}>Ajustes</button>
        </div>
        <BarreraDeError donde={`panel/${tab}`} titulo="Esta pestaña no se pudo mostrar" mensaje="El resto del panel sigue funcionando. Prueba de nuevo o cambia de pestaña.">
        {tab === 'productos' && (
          <>
            <div className="print-actions">
              <div>
                <strong>Imprimir el catálogo</strong>
                <span>Se abre una vista lista para imprimir o guardar como PDF desde el navegador.</span>
              </div>
              <div className="print-actions-buttons">
                <button className="btn-secondary" onClick={() => setPrintMode('clientes')}>Catálogo para clientes</button>
                <button className="btn-secondary" onClick={() => setPrintMode('inventario')}>Hoja de inventario</button>
              </div>
            </div>
            <MigrateImages products={products} settings={settings} saveCatalog={saveCatalog} adminToken={adminToken} showToast={showToast} />
            <MarcasSugeridas products={products} saveCatalog={saveCatalog} adminToken={adminToken} showToast={showToast} />
            <RepasoRapido products={products} saveCatalog={saveCatalog} adminToken={adminToken} showToast={showToast} />
            <ProductList products={products} reservas={reservas} settings={settings} onEdit={(id) => { setEditingId(id); setTab('agregar'); }} onDelete={handleDeleteProduct} />
          </>
        )}
        {tab === 'agregar' && (
          <ProductForm key={editingId || 'new'} editingProduct={editingProduct} productos={products} categories={categories} setCategories={setCategories} settings={settings} onSave={handleSaveProduct} onCancel={() => { setEditingId(null); setTab('productos'); }} saveCatalog={saveCatalog} adminToken={adminToken} showToast={showToast} />
        )}
        {tab === 'ordenes' && (
          <OrdersPanel adminToken={adminToken} products={products} settings={settings} showToast={showToast} onInventoryChanged={refreshCatalog} ordenDestacada={ordenDelAviso} />
        )}
        {tab === 'cotizaciones' && (
          <CotizacionesPanel adminToken={adminToken} products={products} settings={settings} showToast={showToast} onOrdenCreada={refreshCatalog} onFacturaEmitida={refreshCatalog} />
        )}
        {tab === 'facturas' && (
          <FacturasPanel adminToken={adminToken} settings={settings} showToast={showToast} />
        )}
        {tab === 'clientes' && (
          <ClientesPanel adminToken={adminToken} showToast={showToast} />
        )}
        {tab === 'garantias' && (
          <GarantiasPanel adminToken={adminToken} showToast={showToast} />
        )}
        {tab === 'metricas' && (
          <MetricsPanel adminToken={adminToken} showToast={showToast} />
        )}
        {tab === 'ajustes' && (
          <SettingsForm settings={settings} onSaveSettings={handleSaveSettings} authRequest={authRequest} adminToken={adminToken} setAdminToken={setAdminToken} refreshCatalog={refreshCatalog} onLogout={onLogout} showToast={showToast} />
        )}
        </BarreraDeError>
      </div>
      {printMode && <PrintCatalog products={products} settings={settings} modo={printMode} onClose={() => setPrintMode(null)} />}
    </div>
  );
}
