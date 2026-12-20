export default function Loading() {
  return (
    <div role="status" className="flex items-center justify-center gap-3 p-12">
      <span
        aria-hidden
        className="size-5 animate-spin rounded-full border-2 border-teal-800 border-r-transparent"
      />
      Yükleniyor…
    </div>
  );
}
