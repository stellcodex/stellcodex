import { Icon } from "./Tools";
import { useState, type ReactNode } from "react";
import type { AssemblyTree, Occurrence } from "../core-engine/io/stepTree";
export default function FeatureSidebar({
  assembly,
  assemblyWarning,
  solids,
  active: selectedSolid,
  hidden,
  changeSolid,
  badge = "M",
  name,
  history,
  select,
  parameters,
  disabled,
  edit,
}: {
  assembly?: AssemblyTree;
  assemblyWarning?: boolean;
  solids?: number[][];
  active?: number;
  hidden?: number[];
  changeSolid: (index: number, toggle?: boolean) => void;
  badge?: string;
  name: string;
  history: string[];
  select: () => void;
  parameters: (number | undefined)[];
  disabled: boolean;
  edit: (index: number, value: number) => void;
}) {
  const [active, choose] = useState(-1);
  const [size, set] = useState("");
  function renderNode(node: Occurrence): ReactNode {
    if (node.index != null) return renderSolid(node.index, node);
    return (
      <details key={node.name + node.instance} open>
        <summary>
          {node.name}
          {node.instance && " · " + node.instance}
        </summary>
        {node.children.map((child, i) => (
          <div key={i}>{renderNode(child)}</div>
        ))}
      </details>
    );
  }
  function renderSolid(i: number, node?: Occurrence) {
    const volume = solids![i][0];

    const off = hidden?.includes(i);
    return (
      <div key={i} data-occurrence={node?.id}>
        {node && (
          <small title={node.id}>
            {node.name} · {node.instance} · {node.id?.slice(0, 8)}
          </small>
        )}
        <div className="solid-row">
          <button
            disabled={disabled || off}
            aria-pressed={selectedSolid === i}
            title={volume.toFixed(3) + " mm³"}
            onClick={() => changeSolid(i)}
          >
            [S] Gövde {i + 1}
          </button>
          <button
            disabled={disabled}
            aria-label={"Gövde " + (i + 1) + (off ? " göster" : " gizle")}
            onClick={() => changeSolid(i, true)}
          >
            {off ? "Göster" : "Gizle"}
          </button>
        </div>
      </div>
    );
  }
  return (
    <aside aria-label="İşlem ağacı">
      <div className="cad-root">
        <Icon name="cube" />
        <strong>{name}</strong>
      </div>
      <details open>
        <summary>
          Gövdeler <small>{solids?.length ?? 1}</small>
        </summary>
        {solids ? (
          <>
            {assemblyWarning && (
              <small role="alert">
                Montaj eşleşmedi. Gövde düzenleme kapalı.
              </small>
            )}
            {assembly ? (
              <div className="assembly-tree">{renderNode(assembly.root)}</div>
            ) : (
              solids.map((_, i) => renderSolid(i))
            )}
          </>
        ) : (
          <button onClick={select}>
            [{badge}] {name}
          </button>
        )}
      </details>
      <details open>
        <summary>
          İşlem Geçmişi <small>{history.length}</small>
        </summary>
        {history.map((label, i) => (
          <p key={i} className="cad-node">
            <Icon name={i ? "step" : "cube"} />
            {i + 1} · {label}
            {parameters[i] != null && (
              <button
                disabled={disabled}
                aria-label={i + 1 + ". işlemi düzenle"}
                onClick={() => {
                  choose(i);
                  set(String(parameters[i]));
                }}
              >
                Düzenle
              </button>
            )}
            {active === i && !disabled && (
              <span className="cad-edit">
                <input
                  aria-label="Yeni ölçü (mm)"
                  type="number"
                  min="0.01"
                  step=".01"
                  value={size}
                  onChange={(e) => set(e.target.value)}
                />{" "}
                mm
                <button
                  disabled={
                    !(Number(size) > 0) || Number(size) === parameters[i]
                  }
                  onClick={() => {
                    choose(-1);
                    edit(i, Number(size));
                  }}
                >
                  Yeniden çalıştır
                </button>
                <button onClick={() => choose(-1)}>Vazgeç</button>
              </span>
            )}
          </p>
        ))}
      </details>
    </aside>
  );
}
