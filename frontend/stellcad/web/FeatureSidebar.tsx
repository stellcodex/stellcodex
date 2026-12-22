export default function FeatureSidebar({
  badge = "M",
  name,
  history,
  select,
}: {
  badge?: string;
  name: string;
  history: string[];
  select: () => void;
}) {
  return (
    <aside>
      <details open>
        <summary>Gövdeler</summary>
        <button onClick={select}>
          [{badge}] {name}
        </button>
      </details>
      <details open>
        <summary>İşlem Geçmişi</summary>
        {history.map((label, i) => (
          <p key={i}>
            {i + 1} · {label}
          </p>
        ))}
      </details>
    </aside>
  );
}
