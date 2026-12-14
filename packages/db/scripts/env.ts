import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { config } from 'dotenv';

// Load the repo-root .env (then a package-local one), never overriding real env vars.
const here = path.dirname(fileURLToPath(import.meta.url));
config({ path: [path.resolve(here, '../../../.env'), path.resolve(here, '../.env')], quiet: true });
