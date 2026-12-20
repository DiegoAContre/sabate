import fs from 'node:fs';
import path from 'node:path';
import { Database } from 'node-sqlite3-wasm';
import { NextResponse, type NextRequest } from 'next/server';
import { sqlite } from '@/db/client';
import { getSession } from '@/lib/auth';
import { caracasToday } from '@/lib/day';
import { uploadsDir } from '@/lib/photo';

// Daily safety net, called by cron with BACKUP_TOKEN. The file lock means no
// other process can open the DB, so the copy has to run inside the app — and on
// a second connection, because sqlite refuses VACUUM while any statement of the
// live one is still open.
const RETENTION_DAYS = 30;

/** Copia recursiva de la carpeta de fotos. Se salta los temporales de una
 *  subida en curso (la escritura real es atómica: temporal + rename). */
function copyDir(from: string, to: string) {
  fs.mkdirSync(to, { recursive: true });
  for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
    if (entry.name.startsWith('.tmp-')) continue;
    const src = path.join(from, entry.name);
    const dst = path.join(to, entry.name);
    if (entry.isDirectory()) copyDir(src, dst);
    else if (entry.isFile()) fs.copyFileSync(src, dst);
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  const token = req.headers.get('x-backup-token');
  const configured = process.env.BACKUP_TOKEN;
  const authorized =
    session?.role === 'owner' || (configured && token === configured);
  if (!authorized) {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }

  const dbPath = process.env.SQLITE_PATH ?? path.join(process.cwd(), 'data', 'pos.db');
  const dir = process.env.BACKUP_DIR ?? path.join(process.cwd(), 'data', 'backups');
  const uploads = uploadsDir();
  const target = path.join(dir, `pos-${caracasToday()}.db`);
  const uploadsTarget = path.join(dir, `uploads-${caracasToday()}`);
  try {
    fs.mkdirSync(dir, { recursive: true });
    if (!fs.existsSync(target)) {
      const copy = new Database(dbPath);
      try {
        copy.exec(`VACUUM INTO '${target}'`);
      } finally {
        copy.close();
      }
    }

    // Las fotos no viajan en la DB: van en una carpeta propia con la misma
    // retención. Si falla, el respaldo de la DB (lo crítico) sigue valiendo.
    let uploadsCopy: string | null = null;
    let uploadsError: string | null = null;
    try {
      if (fs.existsSync(uploads)) {
        if (!fs.existsSync(uploadsTarget)) copyDir(uploads, uploadsTarget);
        uploadsCopy = path.basename(uploadsTarget);
      }
    } catch (err) {
      uploadsError = err instanceof Error ? err.message : 'No se pudieron copiar las fotos';
    }

    const cutoff = Date.now() - RETENTION_DAYS * 24 * 60 * 60 * 1000;
    for (const entry of fs.readdirSync(dir)) {
      if (!entry.endsWith('.db') && !entry.startsWith('uploads-')) continue;
      const full = path.join(dir, entry);
      if (fs.statSync(full).mtimeMs < cutoff) {
        fs.rmSync(full, { recursive: true, force: true });
      }
    }
    return NextResponse.json({
      file: path.basename(target),
      uploads: uploadsCopy,
      ...(uploadsError ? { uploadsError } : {}),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'No se pudo respaldar' },
      { status: 500 },
    );
  }
}
