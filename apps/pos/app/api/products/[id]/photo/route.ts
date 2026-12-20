import { NextResponse, type NextRequest } from 'next/server';
import { getSession } from '@/lib/auth';
import {
  clearProductPhoto,
  PhotoError,
  readProductPhoto,
  setProductPhoto,
} from '@/lib/photo';

type Context = { params: Promise<{ id: string }> };

function fail(err: unknown) {
  if (err instanceof PhotoError) {
    return NextResponse.json({ error: err.message }, { status: err.status });
  }
  throw err;
}

// La URL no termina en extensión de imagen a propósito: el matcher del
// middleware deja pasar sin sesión todo *.jpg|png|…, y las fotos son datos de
// la tienda. Como el resto de los GET de la API, la sesión la valida el
// middleware; las escrituras revalidan el rol acá.
export async function GET(_req: NextRequest, { params }: Context) {
  const { id } = await params;
  try {
    const photo = await readProductPhoto(id);
    if (!photo) return new NextResponse(null, { status: 404 });
    return new NextResponse(new Uint8Array(photo.bytes), {
      headers: {
        'Content-Type': photo.contentType,
        // El nombre del archivo cambia con cada foto y viaja en `?v=`, así que
        // una URL nunca cambia de contenido: se puede cachear para siempre.
        'Cache-Control': 'private, max-age=31536000, immutable',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return fail(err);
  }
}

export async function POST(req: NextRequest, { params }: Context) {
  const session = await getSession();
  if (session?.role !== 'owner') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }

  const { id } = await params;
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') {
    return NextResponse.json({ error: 'Falta el archivo' }, { status: 400 });
  }

  try {
    const photo = await setProductPhoto(id, file);
    return NextResponse.json({ photo });
  } catch (err) {
    return fail(err);
  }
}

export async function DELETE(_req: NextRequest, { params }: Context) {
  const session = await getSession();
  if (session?.role !== 'owner') {
    return NextResponse.json({ error: 'No autorizado' }, { status: 403 });
  }

  const { id } = await params;
  try {
    await clearProductPhoto(id);
    return NextResponse.json({ photo: null });
  } catch (err) {
    return fail(err);
  }
}
