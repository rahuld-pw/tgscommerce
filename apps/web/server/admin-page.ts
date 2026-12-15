import 'server-only';
import { requirePanel } from './auth';
import { adminContext } from './services';

/** Admin context for a page render (layout already enforced panel access). */
export async function pageAdmin() {
  const user = await requirePanel('admin', '/admin');
  return { user, ctx: await adminContext(user) };
}
