import * as React from "react";
import { downloadCopy } from "./FileTools";
export function Paint({
  url,
  name,
  close,
}: {
  url: string;
  name: string;
  close: () => void;
}) {
  const canvas = React.useRef<HTMLCanvasElement>(null),
    before = React.useRef<ImageData | null>(null);
  const [color, setColor] = React.useState("#dc2626"),
    [width, setWidth] = React.useState(4),
    [ready, set] = React.useState(false);
  React.useEffect(() => {
    const img = new Image();
    img.onload = () => {
      const c = canvas.current;
      if (!c) return;
      const k = Math.min(1, 4096 / Math.max(img.width, img.height));
      c.width = img.width * k;
      c.height = img.height * k;
      c.getContext("2d")!.drawImage(img, 0, 0, c.width, c.height);
      set(true);
    };
    img.src = url;
  }, [url]);
  function draw(e: React.PointerEvent<HTMLCanvasElement>, start = false) {
    const c = e.currentTarget;
    if (start) c.setPointerCapture(e.pointerId);
    if (!c.hasPointerCapture(e.pointerId)) return;
    const ctx = c.getContext("2d")!,
      b = c.getBoundingClientRect(),
      x = ((e.clientX - b.x) * c.width) / b.width,
      y = ((e.clientY - b.y) * c.height) / b.height;
    if (start) {
      before.current = ctx.getImageData(0, 0, c.width, c.height);
      ctx.beginPath();
      ctx.moveTo(x, y);
    }
    ctx.lineCap = "round";
    ctx.strokeStyle = color;
    ctx.lineWidth = width;
    ctx.lineTo(x, y);
    ctx.stroke();
  }
  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center bg-slate-100">
      <div className="flex w-full flex-wrap items-center gap-5 border-b bg-white p-4 text-sm">
        <strong>Çizim · PNG</strong>
        <input
          aria-label="Kalem rengi"
          type="color"
          value={color}
          onChange={(e) => setColor(e.target.value)}
        />
        <input
          aria-label="Kalınlık"
          type="range"
          min="1"
          max="64"
          value={width}
          onChange={(e) => setWidth(+e.target.value)}
        />
        <button
          onClick={() => {
            if (before.current)
              canvas.current
                ?.getContext("2d")
                ?.putImageData(before.current, 0, 0);
          }}
        >
          Son çizgiyi geri al
        </button>
        <button
          disabled={!ready}
          onClick={() =>
            canvas.current?.toBlob((b) => {
              if (b) downloadCopy(b, name + ".png");
            })
          }
        >
          PNG indir
        </button>
        <button onClick={close}>Kapat</button>
      </div>
      <canvas
        className="my-auto max-h-[80vh] max-w-full touch-none bg-white"
        ref={canvas}
        onPointerDown={(e) => draw(e, true)}
        onPointerMove={(e) => draw(e)}
      />
    </div>
  );
}
