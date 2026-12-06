import { getInitials } from '../../utils/initials';
import './Avatar.css';

interface AvatarProps {
  name: string;
  email: string;
  /** Diameter in px. */
  size?: number;
}

/** A round badge with a person's initials. It is decoration, so the name is always shown beside it. */
export function Avatar({ name, email, size = 36 }: AvatarProps) {
  return (
    <span
      className="avatar"
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: size * 0.4 }}
    >
      {getInitials(name, email)}
    </span>
  );
}
