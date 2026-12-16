import { CometSpinner } from '../CometSpinner/CometSpinner';
import './PageLoader.css';

/** The full-page loading screen: the comet spinner, and "Loading…" beneath it. */
export function PageLoader() {
  return (
    <main className="page-loader" aria-busy="true">
      <CometSpinner size={72} />
      <p className="page-loader__text" role="status">
        Loading…
      </p>
    </main>
  );
}
