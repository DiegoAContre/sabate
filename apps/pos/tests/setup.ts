import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// Runs before the test file's imports, so db/client connects to the test DB
// instead of the dev one (its default is data/pos.db).
process.env.SQLITE_PATH = fileURLToPath(
  new URL('../data/pos-test.db', import.meta.url),
);

// Las fotos de los tests van a una carpeta temporal, nunca a data/uploads.
process.env.UPLOADS_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pos-uploads-'));
