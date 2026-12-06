import { useState } from 'react';
import { ActionMenu, type ActionMenuItem } from '../ActionMenu/ActionMenu';
import { Avatar } from '../Avatar/Avatar';
import { Button } from '../Button/Button';
import { Dialog } from '../Dialog/Dialog';
import './AccountMenu.css';

export interface AccountInfo {
  name: string;
  email: string;
  /** True while sign-in is switched off for development, so there is nothing to sign out of. */
  authDisabled: boolean;
  onOpenAccount: () => void;
  /** Should throw if the server could not end the session. */
  onSignOut: () => Promise<void>;
}

interface AccountMenuProps extends AccountInfo {
  /** Which edge of the button the menu lines up with. */
  align?: 'start' | 'end';
}

/**
 * The signed-in person: their initials, and a menu with their name, email, and a way to sign out.
 * The name and email next to the avatar are hidden where space is tight, by the screen that uses it.
 */
export function AccountMenu({
  name,
  email,
  authDisabled,
  onOpenAccount,
  onSignOut,
  align = 'end',
}: AccountMenuProps) {
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);

  const signOut = async () => {
    setBusy(true);
    try {
      await onSignOut();
    } catch {
      // The server could not end the session, so the person is still signed in. Say so.
      setFailed(true);
      setBusy(false);
    }
  };

  const retry = async () => {
    setFailed(false);
    await signOut();
  };

  const items: ActionMenuItem[] = [
    { id: 'account', label: 'Account and data', onSelect: onOpenAccount },
  ];
  if (!authDisabled)
    items.push({ id: 'sign-out', label: 'Sign out', onSelect: () => void signOut() });

  return (
    <>
      <ActionMenu
        label={`Account menu for ${name}, ${email}`}
        align={align}
        items={items}
        menuClassName="account-menu"
        triggerClassName="account-trigger"
        trigger={
          <>
            <Avatar name={name} email={email} />
            <span className="account-trigger__text">
              <span className="account-trigger__name">{name}</span>
              <span className="account-trigger__email">{email}</span>
            </span>
          </>
        }
        header={
          <div className="account-menu__who">
            <Avatar name={name} email={email} size={40} />
            <span className="account-menu__text">
              <strong>{name}</strong>
              <span>{email}</span>
            </span>
          </div>
        }
      />

      <Dialog
        open={failed}
        onClose={() => setFailed(false)}
        title="We couldn't sign you out"
        description="We couldn't reach the server, so you are still signed in. Check your connection and try again."
      >
        <div className="account-menu__actions">
          <Button variant="secondary" onClick={() => setFailed(false)}>
            Close
          </Button>
          <Button disabled={busy} onClick={retry}>
            {busy ? 'Signing out…' : 'Try again'}
          </Button>
        </div>
      </Dialog>
    </>
  );
}
