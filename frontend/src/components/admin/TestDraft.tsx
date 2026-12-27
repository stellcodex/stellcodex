import { useState } from "react";
import { CloudDraft, type Draft } from "./CloudDraft";

const name = "test.txt";

export function TestDraft() {
  const [draft, setDraft] = useState<Draft>({
    name,
    sha: "",
    tree: [],
    docs: {},
  });
  return (
    <details className="border-b border-slate-700 p-3 text-amber-200">
      <summary className="cursor-pointer">Ayrı test alanı</summary>
      <p className="my-2">
        Yalnızca test.txt saklanır. Test kaydını açmak bu kutudaki metni
        değiştirir. Ana taslağınız etkilenmez.
      </p>
      <textarea
        aria-label="Test metni"
        className="w-full rounded bg-slate-800 p-2 text-white"
        value={draft.docs[name]?.text ?? ""}
        maxLength={2000}
        onChange={(e) =>
          setDraft({
            ...draft,
            docs: { [name]: { base: null, text: e.target.value } },
          })
        }
      />
      <CloudDraft testArea draft={draft} disabled={false} restore={setDraft} />
    </details>
  );
}
