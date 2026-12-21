import { and, type Database, eq, schema, sql, writeAudit } from '@gk/db';
import type { SignupDetails } from '@gk/validators';
import { notFound } from '../errors';

/**
 * Finish a customer sign-up once the email OTP has been verified and the session issued: keep
 * an existing name, else store the one given, and add the student (if any) to the account.
 * Runs on the owner connection; the caller has just authenticated `userId` (D-112).
 */
export async function completeSignup(
  db: Database,
  userId: string,
  details: SignupDetails,
  meta: { ip?: string | null; userAgent?: string | null } = {},
): Promise<{ newName: boolean; studentAdded: boolean }> {
  return db.transaction(async (tx) => {
    const [profile] = await tx
      .select({ fullName: schema.profiles.fullName })
      .from(schema.profiles)
      .where(eq(schema.profiles.id, userId))
      .for('update');
    if (!profile) throw notFound('profile');
    const newName = !profile.fullName?.trim();
    if (newName) {
      await tx
        .update(schema.profiles)
        .set({ fullName: details.fullName, updatedAt: sql`now()` })
        .where(eq(schema.profiles.id, userId));
    }

    let studentAdded = false;
    const studentName = details.studentName;
    if (studentName) {
      if (details.schoolId) {
        const school = await tx.query.schools.findFirst({
          where: and(eq(schema.schools.id, details.schoolId), eq(schema.schools.active, true)),
        });
        if (!school) details = { ...details, schoolId: undefined };
      }
      const existing = await tx
        .select({ id: schema.studentProfiles.id })
        .from(schema.studentProfiles)
        .where(
          and(
            eq(schema.studentProfiles.userId, userId),
            sql`lower(${schema.studentProfiles.name}) = lower(${studentName})`,
          ),
        );
      if (existing.length === 0) {
        await tx.insert(schema.studentProfiles).values({
          userId,
          name: studentName,
          schoolId: details.schoolId ?? null,
          grade: details.grade ?? null,
        });
        studentAdded = true;
      }
    }

    await writeAudit(tx, {
      actorType: 'user',
      actorId: userId,
      action: 'account.signup',
      entityType: 'user',
      entityId: userId,
      after: { newName, studentAdded, termsAccepted: true },
      ip: meta.ip ?? null,
      userAgent: meta.userAgent ?? null,
    });
    return { newName, studentAdded };
  });
}
