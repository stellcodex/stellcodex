// No account mutation here. Only the initiating owner panel can complete the exchange.
export function GET() {
  return new Response(
    `<!doctype html><html lang="tr"><meta charset="utf-8"><title>Hesap bağlantısı</title><p>Bu sekmeyi kapatıp Bağlantılar panelindeki sonucu kontrol edin.</p><script>
 const params=new URLSearchParams(location.search);
 history.replaceState(null,"",location.pathname);
 const state=params.get("state");
 if(state && /^[a-f0-9]{64}$/.test(state)){
 const channel=new BroadcastChannel("stell-meta-"+state);
 channel.postMessage({state,code:params.get("code")});
 channel.close();
 }
 </script></html>`,
    {
      headers: {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
      },
    },
  );
}
