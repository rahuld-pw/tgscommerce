import { Stack, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';
import {
  Button,
  Card,
  Chips,
  Empty,
  ErrorBox,
  Field,
  H2,
  Loading,
  Muted,
  Notice,
  Screen,
} from '../components/ui';
import { api, call, errorText, type Schemas } from '../lib/api';
import { format, t } from '../lib/i18n';
import { activeGrades, gradeLabel } from '../lib/logic';
import { useClassLevels } from '../lib/classes';
import { useSession } from '../lib/session';
import { useLoad } from '../lib/use-load';

type Child = Schemas['Child'];
const s = t.growth.children;

function ChildForm({
  child,
  schools,
  onDone,
  onCancel,
}: {
  child?: Child;
  schools: { id: string; name: string }[];
  onDone: (msg: string) => void;
  onCancel?: () => void;
}) {
  useClassLevels();
  const [name, setName] = useState(child?.name ?? '');
  const [schoolId, setSchoolId] = useState(child?.schoolId ?? '');
  const [grade, setGrade] = useState(child?.grade != null ? String(child.grade) : '');
  const [section, setSection] = useState(child?.section ?? '');
  const [birthDate, setBirthDate] = useState(child?.birthDate ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const save = async () => {
    setBusy(true);
    setError(null);
    const body = {
      name: name.trim(),
      schoolId: schoolId || null,
      grade: grade === '' ? null : Number(grade),
      section: section.trim() || null,
      birthDate: birthDate.trim() || null,
    };
    try {
      if (child)
        await call(api.PUT('/me/children/{id}', { params: { path: { id: child.id } }, body }));
      else await call(api.POST('/me/children', { body }));
      onDone(s.saved);
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <View className="gap-3">
      <Field label={s.name} value={name} maxLength={60} onChangeText={setName} />
      <Muted>{s.school}</Muted>
      <Chips
        options={[
          { value: '', label: s.noSchool },
          ...schools.map((x) => ({ value: x.id, label: x.name })),
        ]}
        value={schoolId}
        onChange={setSchoolId}
      />
      <Muted>{s.grade}</Muted>
      <Chips
        options={[
          { value: '', label: '–' },
          ...activeGrades().map((g) => ({ value: String(g), label: gradeLabel(g) })),
        ]}
        value={grade}
        onChange={setGrade}
      />
      <Field
        label={s.section}
        value={section}
        maxLength={4}
        autoCapitalize="characters"
        onChangeText={setSection}
      />
      <Field
        label={`${s.birthDate} (YYYY-MM-DD)`}
        value={birthDate}
        maxLength={10}
        keyboardType="numbers-and-punctuation"
        placeholder="2018-06-21"
        onChangeText={setBirthDate}
      />
      <Muted>{s.birthDateHint}</Muted>
      {error ? <ErrorBox message={error} /> : null}
      <Button
        testID="child-save"
        title={s.save}
        busy={busy}
        disabled={!name.trim()}
        onPress={() => save()}
      />
      {onCancel ? (
        <Button title={t.mobile.common.cancel} variant="ghost" onPress={onCancel} />
      ) : null}
    </View>
  );
}

/** Children on the family account (D-135): their school's booklist and names for labels. */
export default function Children() {
  const { user } = useSession();
  const r = useLoad(async () => {
    if (!user) return null;
    const [kids, schools, lists] = await Promise.all([
      call(api.GET('/me/children')),
      call(api.GET('/schools')),
      call(api.GET('/me/children/lists')),
    ]);
    return { kids: kids.children, schools: schools.schools, lists: lists.lists };
  }, [user?.userId]);
  const [editing, setEditing] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!user)
    return (
      <Screen>
        <Stack.Screen options={{ title: s.title }} />
        <Muted>{t.mobile.account.guest}</Muted>
        <Button title={t.nav.login} onPress={() => router.push('/login')} />
      </Screen>
    );
  if (r.loading && !r.data) return <Loading />;
  const done = (msg: string) => {
    setNotice(msg);
    setEditing(null);
    setAdding(false);
    void r.reload();
  };
  const remove = async (c: Child) => {
    setError(null);
    try {
      await call(api.DELETE('/me/children/{id}', { params: { path: { id: c.id } } }));
      done(s.removed);
    } catch (e) {
      setError(errorText(e));
    }
  };
  const schools = r.data?.schools ?? [];

  return (
    <Screen refreshing={r.refreshing} onRefresh={r.refresh}>
      <Stack.Screen options={{ title: s.title }} />
      <Muted>{s.intro}</Muted>
      {r.error ? <ErrorBox message={r.error} onRetry={r.reload} /> : null}
      {notice ? <Notice tone="success" message={notice} /> : null}
      {error ? <ErrorBox message={error} /> : null}
      {r.data && r.data.kids.length === 0 && !adding ? <Empty message={s.empty} /> : null}
      {r.data?.kids.map((c) => (
        <Card key={c.id} testID="child-card">
          {editing === c.id ? (
            <ChildForm
              child={c}
              schools={schools}
              onDone={done}
              onCancel={() => setEditing(null)}
            />
          ) : (
            <>
              <H2>{c.name}</H2>
              <Muted>
                {[c.schoolName, c.grade != null ? gradeLabel(c.grade) : null, c.section]
                  .filter(Boolean)
                  .join(' · ')}
              </Muted>
              {(() => {
                // Next session's list for the class above (D-154).
                const next = r.data?.lists.find((l) => l.childId === c.id)?.next;
                return next ? (
                  <Button
                    title={format(t.growth.reorder.nextYear, { title: next.title })}
                    icon="arrow-up-circle-outline"
                    onPress={() => router.push(`/booklists/${next.id}`)}
                  />
                ) : null;
              })()}
              {c.schoolSlug ? (
                <Button
                  title={s.booklist}
                  onPress={() => router.push(`/booklists?school=${c.schoolSlug}`)}
                />
              ) : null}
              <View className="flex-row gap-2">
                <View className="flex-1">
                  <Button
                    title={t.mobile.growth.edit}
                    variant="secondary"
                    onPress={() => setEditing(c.id)}
                  />
                </View>
                <View className="flex-1">
                  <Button title={s.remove} variant="ghost" onPress={() => remove(c)} />
                </View>
              </View>
            </>
          )}
        </Card>
      ))}
      {adding ? (
        <Card>
          <H2>{s.add}</H2>
          <ChildForm schools={schools} onDone={done} onCancel={() => setAdding(false)} />
        </Card>
      ) : (
        <Button
          testID="add-child"
          title={s.add}
          variant="secondary"
          onPress={() => setAdding(true)}
        />
      )}
    </Screen>
  );
}
