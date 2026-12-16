import { router } from 'expo-router';
import { format, t } from '../lib/i18n';
import { useSession } from '../lib/session';
import { Button, Card, H2 } from './ui';

/** Staff can switch between shopping, store mode and delivery mode. */
export function ModeSwitcher() {
  const { modes, mode, setMode } = useSession();
  if (modes.length < 2) return null;
  return (
    <Card>
      <H2>{t.mobile.modes.title}</H2>
      {modes
        .filter((m) => m !== mode)
        .map((m) => (
          <Button
            key={m}
            variant="secondary"
            title={format(t.mobile.modes.switchTo, { mode: t.mobile.modes[m] })}
            onPress={() => {
              setMode(m);
              router.replace('/');
            }}
          />
        ))}
    </Card>
  );
}
