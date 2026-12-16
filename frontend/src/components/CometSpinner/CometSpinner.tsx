import type { CSSProperties } from 'react';
import './CometSpinner.css';

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

interface CometSpinnerProps {
  /** The width of the whole spinner in px, tail and all. */
  size?: number;
  /** How much the head shrinks. Smaller gives a bigger head. */
  headScale?: number;
  /** How wide the circle is that the comet travels around. */
  radiusScale?: number;
  /**
   * Announces the spinner to screen readers. Leave it out when text beside the spinner already says
   * what is happening, so it is not read twice.
   */
  label?: string;
  className?: string;
}

/** A comet that circles with a fading tail. It takes its color from the text color around it. */
export function CometSpinner({
  size = 56,
  headScale = 0.2,
  radiusScale = 0.83,
  label,
  className,
}: CometSpinnerProps) {
  // Past about 0.22 the head would shrink to nothing, so the range stops there.
  const head = clamp(headScale, 0.08, 0.22);
  const radius = clamp(radiusScale, 0.3, 1.1);

  // The comet is drawn in units of a small inner box. The head is that box's width times (1 - 4 x head),
  // and it travels on a circle of the given radius, so the box is sized so the whole comet fits `size`.
  const headWidth = 1 - 4 * head;
  const box = size / (2 * radius + headWidth);

  return (
    <span
      className={className ? `comet ${className}` : 'comet'}
      style={{ width: size, height: size }}
      role={label ? 'status' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <span
        className="comet__box"
        aria-hidden="true"
        style={
          {
            width: box,
            height: box,
            '--comet-head': `${(head * 100).toFixed(2)}cqmin`,
            '--comet-radius': `${(radius * 100).toFixed(2)}cqmin`,
          } as CSSProperties
        }
      >
        <span className="comet__orbit" />
      </span>
    </span>
  );
}
