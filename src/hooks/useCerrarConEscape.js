import { useEffect } from 'react';

// Escape cierra la ventana que esté abierta.
//
// No lo hacía ninguna: ni la ficha, ni el carrito, ni el checkout, ni el panel. Es el gesto que
// todo el mundo prueba primero para salir de algo que ocupa la pantalla, y cuando no responde
// la sensación es la de estar atrapado —sobre todo en el móvil, donde la ✕ es pequeña.
//
// Se escucha en `window` y no en el panel porque el foco puede estar en cualquier sitio, o en
// ninguno: si estuviera en el contenedor, Escape funcionaría solo después de haber pinchado
// dentro.
//
// `activo` permite apagarlo mientras hay algo a medias —un pedido guardándose— para que no se
// cierre la ventana en la mitad de una operación.
export function useCerrarConEscape(alCerrar, activo = true) {
  useEffect(() => {
    if (!activo || typeof alCerrar !== 'function') return undefined;
    const alPulsar = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      // Si hay un desplegable nativo abierto, el navegador ya se come la tecla y no llega aquí.
      alCerrar();
    };
    window.addEventListener('keydown', alPulsar);
    return () => window.removeEventListener('keydown', alPulsar);
  }, [alCerrar, activo]);
}
