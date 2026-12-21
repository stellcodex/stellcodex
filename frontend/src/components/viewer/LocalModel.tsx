import * as React from "react";
import { buildAssembly, loadAssembly } from "./stepAssembly";
import { ViewerCanvas } from "./ViewerCanvas";
import { localMesh } from "./localMesh";
import { Mesh } from "three";
export default function LocalModel({
  name,
  url,
}: {
  name: string;
  url: string;
}) {
  const [model, set] = React.useState<ReturnType<
    typeof buildAssembly
  > | null>();
  const [selection, select] = React.useState<string[]>([]);
  const [fit, reset] = React.useState(0);
  React.useEffect(() => {
    const c = new AbortController();
    let resource: ReturnType<typeof buildAssembly> | null = null;
    function done(value: typeof resource) {
      resource = value;
      if (!c.signal.aborted) set(value);
    }
    if (/\.ste?p$/i.test(name))
      loadAssembly(
        "",
        c.signal,
        (parts) => done(parts?.length ? buildAssembly(parts) : null),
        url,
      );
    else
      localMesh("", name, c.signal, url)
        .then(done)
        .catch(() => done(null));
    return () => {
      c.abort();
      resource?.scene.traverse((o) => {
        if (o instanceof Mesh) {
          o.geometry.dispose();
          for (const mat of [o.material].flat()) {
            mat.map?.dispose();
            mat.dispose();
          }
        }
      });
    };
  }, [name, url]);
  if (!model)
    return (
      <p role="status" className="p-8 text-center">
        {model === null
          ? "Model okunamadı. Harici bağımlılıkları ve biçimi kontrol edin."
          : "Model hazırlanıyor…"}
      </p>
    );
  return (
    <div className="flex h-full flex-col gap-2">
      <div className="flex items-center gap-3 px-3 text-sm">
        <strong className="flex-1 truncate">{name}</strong>
        {model.nodes.length} parça
        <button
          className="rounded-lg border bg-white px-3 py-2"
          onClick={() => reset(fit + 1)}
        >
          Sığdır
        </button>
      </div>
      <div className="min-h-0 flex-1">
        <ViewerCanvas
          assembly={model.scene}
          viewer={{
            state: "ready",
            stateMessage: "",
            file: { kind: "3d", originalName: name },
            nodes: model.nodes,
            modelUrl: null,
            contentUrl: null,
          }}
          onSelectOccurrence={(id) => select([id])}
          onClear={() => select([])}
          selectedOccurrenceIds={selection}
          hiddenOccurrenceIds={[]}
          isolatedOccurrenceId={null}
          fitMode="model"
          fitSequence={fit}
        />
      </div>
    </div>
  );
}
