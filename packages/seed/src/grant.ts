/**
 * Create or find a staff account and grant it a role. Safe for production (no demo data).
 *
 *   pnpm --filter @gk/seed staff:grant <email|+91phone> <role> [locationCode] [--name "Full Name"]
 *
 * Roles: super_admin, central_admin, store_manager, store_staff, delivery_agent (the store
 * roles need a location code, e.g. GK-BLR-N). A new email account gets the password from
 * STAFF_INITIAL_PASSWORD (environment only, never an argument); a phone account signs in with OTP.
 * The grant is written to the audit log as a system action (D-103).
 */
/* eslint-disable no-console -- CLI output */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';
import { createAuthProvider } from '@gk/auth';
import { and, createDb, eq, isNull, schema, writeAudit } from '@gk/db';
import { parseServerEnv } from '@gk/validators';

const here = path.dirname(fileURLToPath(import.meta.url));
config({ path: [path.resolve(here, '../../../.env')], quiet: true });

const ROLES = [
  'super_admin',
  'central_admin',
  'store_manager',
  'store_staff',
  'delivery_agent',
] as const;
type StaffRole = (typeof ROLES)[number];
const STORE_ROLES: StaffRole[] = ['store_manager', 'store_staff', 'delivery_agent'];

const args = process.argv.slice(2);
const nameAt = args.indexOf('--name');
const fullName = nameAt >= 0 ? args[nameAt + 1] : undefined;
const positional = args.filter((a, i) => !a.startsWith('--') && (nameAt < 0 || i !== nameAt + 1));
const [login, roleArg, locationCode] = positional;

function fail(message: string): never {
  console.error(message);
  console.error(
    'usage: staff:grant <email|+91phone> <role> [locationCode] [--name "Full Name"]\n' +
      `roles: ${ROLES.join(', ')}`,
  );
  process.exit(1);
}

if (!login || !roleArg) fail('missing arguments');
if (!(ROLES as readonly string[]).includes(roleArg)) fail(`unknown role ${roleArg}`);
const role = roleArg as StaffRole;
const isStoreRole = STORE_ROLES.includes(role);
if (isStoreRole && !locationCode) fail(`${role} needs a location code`);
if (!isStoreRole && locationCode) fail(`${role} is not tied to a location`);
const isEmail = login.includes('@');
if (!isEmail && !/^\+91\d{10}$/.test(login)) fail('phone must look like +91XXXXXXXXXX');

const env = parseServerEnv();
const handle = createDb(env.DATABASE_URL_DIRECT || env.DATABASE_URL, { max: 1 });
try {
  const { db } = handle;
  let locationId: string | null = null;
  if (locationCode) {
    const loc = await db.query.locations.findFirst({
      where: eq(schema.locations.code, locationCode),
    });
    if (!loc) fail(`no location with code ${locationCode}`);
    locationId = loc.id;
  }

  const email = isEmail ? login.toLowerCase() : undefined;
  const phone = isEmail ? undefined : login;
  let profile = await db.query.profiles.findFirst({
    where: email ? eq(schema.profiles.email, email) : eq(schema.profiles.phone, phone!),
  });
  if (!profile) {
    const password = process.env.STAFF_INITIAL_PASSWORD;
    if (email && (!password || password.length < 12)) {
      fail('set STAFF_INITIAL_PASSWORD (12+ characters) in the environment for a new account');
    }
    const identity = await createAuthProvider(env, db).createUser({ email, phone, password });
    [profile] = await db
      .insert(schema.profiles)
      .values({ id: identity.userId, email: email ?? null, phone: phone ?? null, fullName })
      .onConflictDoUpdate({ target: schema.profiles.id, set: { email, phone } })
      .returning();
    console.log(`created account ${login}`);
  } else if (fullName && !profile.fullName) {
    await db.update(schema.profiles).set({ fullName }).where(eq(schema.profiles.id, profile.id));
  }
  const userId = profile!.id;

  await db.transaction(async (tx) => {
    const existing = await tx.query.userRoles.findFirst({
      where: and(
        eq(schema.userRoles.userId, userId),
        eq(schema.userRoles.role, role),
        locationId
          ? eq(schema.userRoles.locationId, locationId)
          : isNull(schema.userRoles.locationId),
      ),
    });
    if (existing) {
      console.log(`${login} already has ${role}${locationCode ? ` at ${locationCode}` : ''}`);
      return;
    }
    await tx.insert(schema.userRoles).values({ userId, role, locationId });
    await writeAudit(tx, {
      actorType: 'system',
      action: 'staff.role_granted',
      entityType: 'user',
      entityId: userId,
      after: { role, locationCode: locationCode ?? null, via: 'cli' },
    });
    console.log(`granted ${role}${locationCode ? ` at ${locationCode}` : ''} to ${login}`);
  });
} finally {
  await handle.close();
}
