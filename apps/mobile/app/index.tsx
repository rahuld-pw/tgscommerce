import { Redirect } from 'expo-router';
import { Loading } from '../components/ui';
import { useSession } from '../lib/session';

/** Opens the app in the user's mode: shopping, store mode or delivery mode. */
export default function Index() {
  const { ready, mode } = useSession();
  if (!ready) return <Loading />;
  if (mode === 'store') return <Redirect href="/store" />;
  if (mode === 'agent') return <Redirect href="/agent" />;
  return <Redirect href="/(shop)" />;
}
