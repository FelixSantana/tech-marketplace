// Los otros productos de la misma categoria, para el pie de una ficha.
//
// Copia de api/_lib/relacionados.cjs, donde esta explicado el porque. Lo que importa aqui es
// que React pinte EXACTAMENTE la misma lista que el servidor: si las dos difieren, el visitante
// ve una cosa y el rastreador otra, y eso tiene nombre. Una prueba compara las dos copias.

import { destacadosPrimero } from './vitrina';

export const MAX_RELACIONADOS = 6;

export function relacionados(producto, productos, max) {
  const tope = Number.isFinite(max) ? max : MAX_RELACIONADOS;
  const categoria = String((producto && producto.category) || '').trim();
  if (!categoria || tope <= 0) return [];
  const mismos = (productos || []).filter((p) => p
    && p.id !== (producto && producto.id)
    && String(p.category || '').trim() === categoria);
  return destacadosPrimero(mismos).slice(0, tope);
}
