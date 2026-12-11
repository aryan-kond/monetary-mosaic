import { Button } from '../Button/Button';
import './FirstRunBanner.css';

interface FirstRunBannerProps {
  name: string;
  busy: boolean;
  onAddSample: () => void;
}

/** Shown while an account has no transactions at all. */
export function FirstRunBanner({ name, busy, onAddSample }: FirstRunBannerProps) {
  const firstName = name.trim().split(/\s+/)[0];

  return (
    <section className="first-run" aria-labelledby="first-run-title">
      <div className="first-run__text">
        <h2 id="first-run-title" className="first-run__title">
          Welcome, {firstName}
        </h2>
        <p>
          Your account is empty. Use Import statement to add a CSV from your bank, or add some
          example transactions to see every screen filled in first. You can remove the examples at
          any time.
        </p>
      </div>
      <Button variant="secondary" disabled={busy} onClick={onAddSample}>
        {busy ? 'Adding…' : 'Add sample data'}
      </Button>
    </section>
  );
}
