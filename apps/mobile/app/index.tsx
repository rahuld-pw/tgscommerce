import { Stack } from 'expo-router';
import { StyleSheet, Text, View } from 'react-native';
import { getMessages } from '@gk/i18n';
import { colors, spacing } from '@gk/ui-tokens';
import { API_BASE_URL } from '../lib/config';

const t = getMessages('en');

/** Placeholder home. Customer flows, store mode and agent mode are built in Phase 8. */
export default function Home() {
  return (
    <View style={styles.container}>
      <Stack.Screen options={{ title: t.app.name }} />
      <Text style={styles.title}>{t.app.name}</Text>
      <Text style={styles.body}>{t.app.tagline}</Text>
      <Text style={styles.meta}>API: {API_BASE_URL}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, padding: spacing.xl, gap: spacing.md, backgroundColor: colors.surface },
  title: { fontSize: 24, fontWeight: '700', color: colors.ink[900] },
  body: { fontSize: 16, color: colors.ink[700] },
  meta: { fontSize: 12, color: colors.ink[500] },
});
