import { Component } from 'react';

// La red debajo del trapecio.
//
// React desmonta TODO el arbol cuando un componente revienta al pintar. Sin una barrera, un
// `undefined.algo` en cualquiera de los treinta y pico componentes deja la pagina en blanco: ni
// un mensaje, ni un boton, ni la posibilidad de volver atras. Se comprobo en una prueba: una
// respuesta inesperada de /api/evento borro el panel entero, pestañas incluidas.
//
// Una barrera no arregla el fallo, pero convierte "pantalla en blanco" en "algo se rompio aqui,
// vuelve a intentarlo", que es la diferencia entre una tienda que parece caida y una que
// parece tener un problema puntual.
//
// Tiene que ser una clase: React no ofrece esto con hooks.
export default class BarreraDeError extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidCatch(error, info) {
    // Al registro del navegador, que es donde se mira cuando alguien reporta el fallo. No se
    // manda a ningun servicio: la tienda no tiene ninguno y no se va a inventar uno aqui.
    console.error('[barrera]', this.props.donde || 'app', error, info && info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    // `reintentar` solo vuelve a pintar. Si lo que fallo fueron unos datos malos que siguen en
    // memoria, volvera a fallar, y por eso al lado esta el boton que recarga de verdad.
    return (
      <div className="barrera">
        <div className="barrera-caja">
          <div className="barrera-icono" aria-hidden="true">!</div>
          <h2>{this.props.titulo || 'Algo se rompió aquí'}</h2>
          <p>{this.props.mensaje || 'No pudimos mostrar esta parte. Puedes intentarlo de nuevo o recargar la página.'}</p>
          <div className="barrera-acciones">
            <button type="button" className="btn-secondary" onClick={() => this.setState({ error: null })}>Intentar de nuevo</button>
            <button type="button" className="btn-primary" onClick={() => window.location.reload()}>Recargar la página</button>
          </div>
        </div>
      </div>
    );
  }
}
