import { useCallback, useEffect, useMemo, useState } from 'react';
import { mensajeDeFallo } from '../lib/errorApi';

// La agenda de clientes, en un solo sitio.
//
// La usan tres pantallas —Clientes, Cotizaciones y Facturas— y por eso vive aquí: con un fetch
// suelto en cada una, el cliente que acabas de crear desde una cotización no aparecía en el
// panel hasta recargar, y el que borrabas en el panel seguía saliendo en el selector.
//
// No se guarda en caché entre montajes a propósito. Son como mucho mil nombres y la llamada
// tarda lo que tarda; una caché vieja que enseña un teléfono que ya cambió hace más daño que
// medio segundo de espera.

export const RUTA_CLIENTES = '/api/orders?recurso=clientes';

export function useClientes(adminToken, showToast) {
  const [clientes, setClientes] = useState([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const headers = useMemo(() => ({ Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' }), [adminToken]);

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(RUTA_CLIENTES, { headers });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mensajeDeFallo(r, data, 'No se pudieron cargar los clientes.'));
      setError('');
      setClientes(data.clientes || []);
    } catch (e) { setError(e.message); } finally { setCargando(false); }
  }, [headers]);

  // Sincronizar con algo de fuera al montar es el caso que la propia regla exime.
  // eslint-disable-next-line react/set-state-in-effect
  useEffect(() => { cargar(); }, [cargar]);

  // Las tres escrituras devuelven el cliente guardado por el servidor —con su id y su limpieza
  // hecha—, o null si falló. Quien llama necesita ese id para meterlo en el documento.
  const escribir = useCallback(async (metodo, cuerpo, porDefecto) => {
    try {
      const r = await fetch(RUTA_CLIENTES, { method: metodo, headers, body: JSON.stringify(cuerpo) });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(mensajeDeFallo(r, data, porDefecto));
      await cargar();
      return data.cliente || { ok: true };
    } catch (e) { showToast?.(e.message); return null; }
  }, [headers, cargar, showToast]);

  const crear = useCallback((datos) => escribir('POST', datos, 'No se pudo guardar el cliente.'), [escribir]);
  const actualizar = useCallback((datos) => escribir('PUT', datos, 'No se pudo actualizar el cliente.'), [escribir]);
  const eliminar = useCallback((id) => escribir('DELETE', { id }, 'No se pudo eliminar el cliente.'), [escribir]);

  return { clientes, cargando, error, cargar, crear, actualizar, eliminar };
}
