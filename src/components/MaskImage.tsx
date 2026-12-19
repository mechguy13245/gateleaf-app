import { useEffect, useRef, useState, type PointerEvent } from "react";
import { Modal, Notice } from "./shared";
import styles from "./MaskImage.module.css";

type Point = { x: number; y: number };
type Box = { from: Point; to: Point };

function position(event: PointerEvent<HTMLCanvasElement>): Point {
  const el = event.currentTarget;
  const { left, top, width, height } = el.getBoundingClientRect();
  return {
    x: Math.round(((event.clientX - left) * el.width) / width),
    y: Math.round(((event.clientY - top) * el.height) / height),
  };
}

function paint(canvas: HTMLCanvasElement, image: ImageBitmap, boxes: Box[]) {
  const context = canvas.getContext("2d")!;
  context.fillStyle = "white";
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  context.fillStyle = "black";
  for (const { from, to } of boxes) {
    context.fillRect(from.x, from.y, to.x - from.x, to.y - from.y);
  }
}

export default function MaskImage({
  file,
  close,
  apply,
  index,
}: {
  file: File;
  index: number;
  close: () => void;
  apply: (masked: File) => void;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [image, setImage] = useState<ImageBitmap>();
  const [boxes, setBoxes] = useState<Box[]>([]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState(false);
  const [drag, setDrag] = useState<Box>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    let cancelled = false;
    let bitmap: ImageBitmap | undefined;
    async function open() {
      const header = new Uint8Array(await file.slice(0, 8).arrayBuffer());
      const signature =
        file.type === "image/jpeg"
          ? [255, 216, 255]
          : [137, 80, 78, 71, 13, 10, 26, 10];
      if (signature.some((n, i) => header[i] !== n)) throw Error();
      bitmap = await createImageBitmap(file);
      if (cancelled) return bitmap.close();
      const { width, height } = bitmap;
      if (width * height > 25_000_000) throw Error();
      const scale = Math.min(1, 2000 / Math.max(width, height));
      ref.current!.width = Math.max(1, Math.round(width * scale));
      ref.current!.height = Math.max(1, Math.round(height * scale));
      setImage(bitmap);
    }
    open().catch(() => {
      if (!cancelled)
        setError(
          "Use a smaller JPG or PNG, or paste the relevant text instead.",
        );
    });
    return () => {
      cancelled = true;
      bitmap?.close();
    };
  }, [file]);
  useEffect(() => {
    if (image) paint(ref.current!, image, drag ? [...boxes, drag] : boxes);
  }, [image, drag, boxes]);

  function save() {
    const canvas = ref.current;
    if (!canvas || !image || !boxes.length || busy || drag) return;
    setBusy(true);
    // Bake the rectangles into pixels. No metadata, original bytes, names
    // or reversible drawing layers are included in the replacement file.
    paint(canvas, image, boxes);
    canvas.toBlob(
      (blob) => {
        if (ref.current !== canvas) return;
        if (!blob || blob.size > 3.5 * 1024 * 1024) {
          setBusy(false);
          setError("This copy is too large. Try a cropped screenshot instead.");
          return;
        }
        apply(
          new File([blob], "Redacted image " + (index + 1) + ".jpg", {
            type: "image/jpeg",
          }),
        );
      },
      "image/jpeg",
      0.93,
    );
  }

  return (
    <Modal
      title="Hide private details"
      close={() => {
        if (
          !busy &&
          (!boxes.length ||
            confirm(
              "Discard your redaction boxes? The original image will remain selected.",
            ))
        )
          close();
      }}
      wide
    >
      <p>
        Drag a box over each name, ID, barcode or booking reference. Check every
        box before continuing. Your original file stays on your device.
      </p>
      {error && <Notice>{error}</Notice>}
      {!image && !error && <span role="status">Opening image…</span>}
      {image && (
        <div className="row split wrap">
          <label>
            Zoom{" "}
            <select
              aria-label="Image zoom"
              value={zoom}
              onChange={(e) => {
                setZoom(+e.target.value);
                setPan(false);
              }}
            >
              <option value={1}>Fit image</option>
              <option value={2}>2×</option>
              <option value={3}>3×</option>
              <option value={4}>4×</option>
            </select>
          </label>
          {zoom > 1 && (
            <button
              type="button"
              className="border-btn"
              aria-pressed={pan}
              onClick={() => setPan(!pan)}
            >
              {pan ? "Draw boxes" : "Move around image"}
            </button>
          )}
        </div>
      )}
      <div className={styles.viewport}>
        <canvas
          hidden={!image}
          ref={ref}
          aria-label="Image to redact"
          className={styles.preview}
          style={
            zoom === 1
              ? undefined
              : {
                  width: zoom * 100 + "%",
                  maxWidth: "none",
                  maxHeight: "none",
                  touchAction: pan ? "pan-x pan-y" : "none",
                  cursor: pan ? "default" : "crosshair",
                }
          }
          onPointerDown={(event) => {
            if (pan || !event.isPrimary || event.button !== 0 || busy) return;
            event.currentTarget.setPointerCapture(event.pointerId);
            const point = position(event);
            setDrag({ from: point, to: point });
          }}
          onPointerMove={(event) => {
            if (event.isPrimary && drag)
              setDrag({ ...drag, to: position(event) });
          }}
          onPointerCancel={() => setDrag(undefined)}
          onPointerUp={(event) => {
            if (!event.isPrimary || !drag) return;
            const { from } = drag;
            const to = position(event);
            if (Math.abs(from.x - to.x) >= 2 && Math.abs(from.y - to.y) >= 2)
              setBoxes([...boxes, { from, to }]);
            setDrag(undefined);
          }}
        />
      </div>
      <div className="row split wrap">
        <button
          className="link"
          disabled={busy || !boxes.length}
          onClick={() => setBoxes(boxes.slice(0, -1))}
        >
          Undo last box
        </button>
        <button
          className="primary"
          disabled={busy || !!drag || !boxes.length}
          onClick={save}
        >
          Use redacted copy
        </button>
      </div>
      <p className="fine">
        This replaces the selected file in this tab. You can also remove the
        image and paste the relevant text.
      </p>
    </Modal>
  );
}
