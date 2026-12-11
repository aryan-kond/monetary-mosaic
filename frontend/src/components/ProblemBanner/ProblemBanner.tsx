import { Button } from '../Button/Button';
import './ProblemBanner.css';

interface ProblemBannerProps {
  message: string;
  onDismiss: () => void;
}

/** Says that something could not be saved. Nothing on screen changed, and the person can carry on. */
export function ProblemBanner({ message, onDismiss }: ProblemBannerProps) {
  return (
    <div className="problem-banner" role="alert">
      <div>
        <p className="problem-banner__title">That did not work</p>
        <p>{message}</p>
      </div>
      <Button variant="secondary" size="compact" onClick={onDismiss}>
        Dismiss
      </Button>
    </div>
  );
}
