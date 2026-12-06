import { useEffect, useRef, useState, type ReactNode } from 'react';
import gsap from 'gsap';
import { Menu } from 'lucide-react';
import { useMediaQuery } from '../../hooks/useMediaQuery';
import { useSmoothScroll } from '../../hooks/useSmoothScroll';
import { AccountMenu, type AccountInfo } from '../AccountMenu/AccountMenu';
import { Logo } from '../Logo/Logo';
import { Sidebar, type DataNote } from '../Sidebar/Sidebar';
import type { NavId } from '../Sidebar/navItems';
import './AppShell.css';

/** Below this width the sidebar becomes a drawer. Keep in sync with AppShell.css. */
const MOBILE_QUERY = '(max-width: 899px)';
const DESKTOP_QUERY = '(min-width: 900px)';
/** Guidelines: dialogs and drawers use 300-350 ms. */
const DRAWER_SECONDS = 0.33;
const COLLAPSED_STORAGE_KEY = 'mm.sidebarCollapsed';

function readCollapsedPreference(): boolean {
  try {
    return window.localStorage.getItem(COLLAPSED_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

function saveCollapsedPreference(collapsed: boolean) {
  try {
    window.localStorage.setItem(COLLAPSED_STORAGE_KEY, String(collapsed));
  } catch {
    // Storage can be blocked. The choice then lasts only until the page reloads.
  }
}

interface AppShellProps {
  activeId: NavId;
  onNavigate: (id: NavId) => void;
  dataNote: DataNote;
  /** The signed-in person, shown in the sidebar and in the top bar on small screens. */
  account: AccountInfo;
  children: ReactNode;
}

export function AppShell({ activeId, onNavigate, dataNote, account, children }: AppShellProps) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [collapsedPreference, setCollapsedPreference] = useState(readCollapsedPreference);
  const isDesktop = useMediaQuery(DESKTOP_QUERY);
  /** The rail only exists on desktop. The mobile drawer is always full width. */
  const sidebarCollapsed = isDesktop && collapsedPreference;

  const shellRef = useRef<HTMLDivElement>(null);
  const sidebarRef = useRef<HTMLDivElement>(null);
  const backdropRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const timelineRef = useRef<gsap.core.Timeline | null>(null);

  useSmoothScroll(drawerOpen);

  // Build the drawer animation only while the viewport is small.
  useEffect(() => {
    const mm = gsap.matchMedia(shellRef.current ?? undefined);
    mm.add(MOBILE_QUERY, () => {
      const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const timeline = gsap.timeline({
        paused: true,
        defaults: { duration: reduceMotion ? 0.001 : DRAWER_SECONDS, ease: 'power2.out' },
        onComplete: () => {
          sidebarRef.current?.querySelector<HTMLElement>('.nav-link')?.focus();
        },
        onReverseComplete: () => {
          menuButtonRef.current?.focus();
        },
      });
      timeline
        .fromTo(
          sidebarRef.current,
          { xPercent: -100, autoAlpha: 0 },
          { xPercent: 0, autoAlpha: 1 },
          0,
        )
        .fromTo(backdropRef.current, { autoAlpha: 0 }, { autoAlpha: 1 }, 0);
      timelineRef.current = timeline;

      return () => {
        timelineRef.current = null;
      };
    });
    return () => mm.revert();
  }, []);

  useEffect(() => {
    const timeline = timelineRef.current;
    if (!timeline) return;
    if (drawerOpen) {
      timeline.play();
    } else if (timeline.progress() > 0) {
      timeline.reverse();
    }
  }, [drawerOpen]);

  // Escape closes the drawer.
  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setDrawerOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  // Growing past the breakpoint resets the drawer so it is never stuck open.
  useEffect(() => {
    const query = window.matchMedia(MOBILE_QUERY);
    const onChange = (event: MediaQueryListEvent) => {
      if (!event.matches) setDrawerOpen(false);
    };
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, []);

  const handleNavigate = (id: NavId) => {
    onNavigate(id);
    setDrawerOpen(false);
  };

  const handleToggleCollapsed = () => {
    const next = !collapsedPreference;
    setCollapsedPreference(next);
    saveCollapsedPreference(next);
  };

  // Opening the account screen from the drawer should also close the drawer.
  const accountInfo: AccountInfo = {
    ...account,
    onOpenAccount: () => {
      account.onOpenAccount();
      setDrawerOpen(false);
    },
  };

  return (
    <div
      className={sidebarCollapsed ? 'app-shell app-shell--collapsed' : 'app-shell'}
      ref={shellRef}
    >
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>

      <header className="app-shell__topbar" inert={drawerOpen}>
        <button
          ref={menuButtonRef}
          type="button"
          className="icon-button"
          aria-label="Open navigation"
          aria-expanded={drawerOpen}
          aria-controls="app-sidebar"
          onClick={() => setDrawerOpen(true)}
        >
          <Menu size={20} strokeWidth={1.75} aria-hidden="true" />
        </button>
        <Logo variant="mark" height={36} />
        <div className="app-shell__topbar-account">
          <AccountMenu {...accountInfo} align="end" />
        </div>
      </header>

      <div
        className="app-shell__backdrop"
        ref={backdropRef}
        aria-hidden="true"
        onClick={() => setDrawerOpen(false)}
      />

      <div id="app-sidebar" className="app-shell__sidebar" ref={sidebarRef} data-lenis-prevent>
        <Sidebar
          activeId={activeId}
          onNavigate={handleNavigate}
          onClose={() => setDrawerOpen(false)}
          collapsed={sidebarCollapsed}
          onToggleCollapsed={isDesktop ? handleToggleCollapsed : undefined}
          dataNote={dataNote}
          account={accountInfo}
        />
      </div>

      <main id="main-content" className="app-shell__main" tabIndex={-1} inert={drawerOpen}>
        <div className="app-shell__content">{children}</div>
      </main>
    </div>
  );
}
