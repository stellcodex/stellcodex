import { useEffect, useState } from "react";
import { getServerResources } from "@/lib/api/admin";

function capacity(pair?: [number, number] | null) {
  if (!pair?.[1]) return {};
  const [used, total] = pair;
  return {
    value: 100 * used / total,
    detail: pair.map(n => (n / 2**30).toLocaleString("tr-TR", {maximumFractionDigits: 1})).join(" / ") + " GiB"
  };
}

export default function ServerResources({refresh}: {refresh:string}) {
  const [data,setData] = useState<Awaited<ReturnType<typeof getServerResources>>>();
  const [status,setStatus] = useState("Ölçülüyor…");
  useEffect(() => {
    let pending = false;
    const controller = new AbortController();
    async function poll() {
      if (document.hidden || pending) return;
      pending = true;
      const timeout = setTimeout(() => request.abort(), 10000);
      const request = new AbortController();
      const cancel = () => request.abort();
      controller.signal.addEventListener("abort", cancel);
      try {
        const sample = await getServerResources(request.signal);
        if (!controller.signal.aborted) {
          setData(sample);
          setStatus(new Date().toLocaleTimeString("tr-TR") + " · 30 sn aralıkla");
        }
      } catch {
        if (!controller.signal.aborted) {
          setData(undefined);
          setStatus("Sunucu ölçümleri alınamadı");
        }
      } finally {
        clearTimeout(timeout);
        controller.signal.removeEventListener("abort", cancel);
        pending = false;
      }
    }
    void poll();
    const timer = setInterval(poll,30000);
    document.addEventListener("visibilitychange",poll);
    return () => {
      controller.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange",poll);
    };
  }, [refresh]);
  const seconds = data?.uptime;
  const items = [
    {label:"İşlemci", value:data?.cpu, detail:data?.cores ? data.cores+" mantıksal çekirdek" : undefined},
    {label:"RAM", ...capacity(data?.memory)},
    {label:"Disk /", ...capacity(data?.disk)}
  ];
  return <section className="rounded-2xl bg-slate-900 p-5 text-white">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="font-semibold">API sunucusu</h2>
      <span className="text-xs text-slate-300">{status}</span>
    </div>
    <div className="my-5 grid gap-5 sm:grid-cols-3">
      {items.map(({label,value,detail}) => <div key={label}>
        <div className="flex items-baseline justify-between gap-2"><span>{label}</span>
          <strong className="text-xl tabular-nums">{value==null?"—":"%"+value.toLocaleString("tr-TR",{maximumFractionDigits:1})}</strong>
        </div>
        <div className="my-2 h-2 overflow-hidden rounded-full bg-slate-700">
          {value!=null && <div className={value>=90?"h-full bg-amber-400":"h-full bg-teal-400"} style={{width:value+"%"}}/>}
        </div>
        <span className="text-sm text-slate-300">{detail}</span>
      </div>)}
    </div>
    <p className="text-xs text-slate-300">{seconds!=null && "Çalışma süresi "+Math.floor(seconds/86400)+" gün "+Math.floor(seconds/3600)%24+" sa "+Math.floor(seconds/60)%60+" dk · "}İşletim sisteminin gösterdiği değerler konteyner sınırlarından farklı olabilir.</p>
  </section>
}
