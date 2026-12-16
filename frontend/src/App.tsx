import { Workspace } from './Workspace';
import { isAuthPreview, previewSignIn, previewSignUp } from './auth/preview';
import { useSession } from './auth/useSession';
import { PageLoader } from './components/PageLoader/PageLoader';
import { SessionNotice } from './components/SessionNotice/SessionNotice';
import { AuthPage } from './pages/Auth/AuthPage';
import { NotFoundPage } from './pages/NotFound/NotFoundPage';
import { isKnownPath } from './utils/routes';

function AppWithSession() {
  const { state, authDisabled, retry, signIn, signUp, signOut } = useSession();

  // Development only: look at the sign-in screens without a backend.
  if (isAuthPreview) return <AuthPage onSignIn={previewSignIn} onSignUp={previewSignUp} />;

  switch (state.status) {
    case 'checking':
      return <PageLoader />;
    case 'unreachable':
      return (
        <SessionNotice
          title="We couldn't reach the server"
          text="We can't check whether you're signed in right now. Nothing has been lost. Try again in a moment."
          action={{ label: 'Try again', onClick: retry }}
        />
      );
    case 'signedOut':
      return (
        <AuthPage
          onSignIn={({ email, password }) => signIn(email, password)}
          onSignUp={({ name, email, password }) => signUp(name, email, password)}
        />
      );
    case 'signedIn':
      // Keyed by person, so nothing one account had open can carry over to another.
      return (
        <Workspace
          key={state.user.id}
          user={state.user}
          authDisabled={authDisabled}
          onSignOut={signOut}
        />
      );
  }
}

export default function App() {
  // Any address other than the start page is one we do not have. Saying so needs no sign-in.
  if (!isKnownPath(window.location.pathname)) return <NotFoundPage />;
  return <AppWithSession />;
}
