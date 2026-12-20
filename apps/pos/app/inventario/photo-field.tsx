'use client';

import { useEffect, useRef, useState } from 'react';

// Solo se guarda una miniatura: no hay sharp en la caja de 32 bits, así que el
// recorte lo hace el navegador antes de subir.
const MAX_SIDE = 200;
const JPEG_QUALITY = 0.8;
const MAX_BYTES = 4 * 1024 * 1024;

export interface PhotoChange {
  /** Miniatura ya recortada, lista para subir (null = no tocar la foto). */
  file: File | null;
  /** Borrar la foto que ya está guardada. */
  remove: boolean;
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('No se pudo leer la imagen'));
    img.src = src;
  });
}

/** Recorta a 200 px de lado mayor y comprime a JPEG. En navegadores sin
 *  `canvas.toBlob` devuelve el archivo original (el server lo acepta igual). */
async function makeThumbnail(file: File): Promise<File> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const width = Math.max(1, Math.round(img.width * scale));
    const height = Math.max(1, Math.round(img.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (!ctx || typeof canvas.toBlob !== 'function') return file;
    // Fondo blanco: un PNG transparente pasado a JPEG quedaría negro.
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(img, 0, 0, width, height);
    const blob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY),
    );
    return blob ? new File([blob], 'foto.jpg', { type: 'image/jpeg' }) : file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Sube o quita la foto del producto. Devuelve el mensaje de error, o null. */
export async function syncPhoto(
  productId: string,
  change: PhotoChange,
): Promise<string | null> {
  try {
    if (change.file) {
      const form = new FormData();
      form.append('file', change.file, 'foto.jpg');
      const res = await fetch(`/api/products/${productId}/photo`, {
        method: 'POST',
        body: form,
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        return data?.error ?? 'No se pudo guardar la foto';
      }
      return null;
    }
    if (change.remove) {
      const res = await fetch(`/api/products/${productId}/photo`, { method: 'DELETE' });
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { error?: string } | null;
        return data?.error ?? 'No se pudo quitar la foto';
      }
    }
    return null;
  } catch {
    return 'No se pudo guardar la foto';
  }
}

export function PhotoField({
  current,
  onChange,
  disabled = false,
}: {
  /** URL de la foto ya guardada (null si el producto no tiene). */
  current: string | null;
  onChange: (next: PhotoChange) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!preview) return;
    return () => URL.revokeObjectURL(preview);
  }, [preview]);

  async function pick(file: File | undefined) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('El archivo no es una imagen');
      return;
    }
    if (file.size > MAX_BYTES) {
      setError('La foto supera los 4 MB');
      return;
    }
    try {
      const thumb = await makeThumbnail(file);
      setError('');
      setPreview(URL.createObjectURL(thumb));
      onChange({ file: thumb, remove: false });
    } catch {
      setError('No se pudo leer la imagen');
    }
  }

  function clear() {
    setPreview(null);
    if (inputRef.current) inputRef.current.value = '';
    onChange({ file: null, remove: current !== null });
  }

  const shown = preview ?? current;

  return (
    <div>
      <span className="mb-1 block text-sm font-medium">
        Foto <span className="font-normal text-slate-400">(opcional)</span>
      </span>
      <div className="flex items-center gap-3">
        {shown ? (
          <img
            src={shown}
            alt=""
            className="h-14 w-14 shrink-0 rounded-lg border border-slate-200 object-cover"
          />
        ) : (
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-lg border border-dashed border-slate-300">
            <svg className="h-6 w-6 fill-slate-300" viewBox="0 0 24 24">
              <path d="M21 19V5c0-1.1-.9-2-2-2H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2zM8.5 13.5l2.5 3.01L14.5 12l4.5 6H5l3.5-4.5z" />
            </svg>
          </span>
        )}
        <div className="min-w-0 flex-1">
          <input
            ref={inputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            disabled={disabled}
            onChange={(e) => pick(e.target.files?.[0])}
            className="w-full px-3 py-2 text-sm"
          />
          {shown && (
            <button
              type="button"
              onClick={clear}
              disabled={disabled}
              className="mt-1 text-xs text-slate-500 underline hover:text-slate-700 disabled:opacity-50"
            >
              Quitar foto
            </button>
          )}
        </div>
      </div>
      {error && <p className="mt-1 text-xs text-red-600">{error}</p>}
      <p className="mt-1 text-xs text-slate-400">
        Se guarda una miniatura de 200 px. Un producto sin foto se ve igual, con
        un recuadro vacío.
      </p>
    </div>
  );
}
