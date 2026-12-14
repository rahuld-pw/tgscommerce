import 'server-only';
import { getDb } from '@gk/db';

export const db = () => getDb();
