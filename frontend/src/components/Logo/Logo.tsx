import '@fontsource/caveat/700.css';
import logoMark from '../../assets/logo-mark.svg';
import './Logo.css';

/**
 * The size of the words as a share of the logo's height. Handwriting looks smaller than a regular
 * typeface at the same size, so this is larger than it would be for plain text. Change this one
 * number to make the words bigger or smaller, and they keep their place next to the ring.
 */
const WORD_SIZE = 0.38;

interface LogoProps {
  /** "full" is the ring with the words; "mark" is the ring only. */
  variant?: 'full' | 'mark';
  /** Height of the ring in px. The words and the spacing scale from it. */
  height?: number;
}

export function Logo({ variant = 'full', height = variant === 'full' ? 72 : 36 }: LogoProps) {
  if (variant === 'mark') {
    return (
      <img
        src={logoMark}
        alt="Monetary Mosaic"
        height={height}
        style={{ display: 'block', width: 'auto', height }}
      />
    );
  }

  // The words are real text, so they stay sharp at any size. The whole lockup is announced once,
  // as "Monetary Mosaic".
  return (
    <span
      className="logo"
      role="img"
      aria-label="Monetary Mosaic"
      style={{ fontSize: height * WORD_SIZE }}
    >
      <img className="logo__mark" src={logoMark} alt="" height={height} style={{ height }} />
      <span className="logo__word" aria-hidden="true">
        <span>Monetary</span>
        <span>Mosaic</span>
      </span>
    </span>
  );
}
