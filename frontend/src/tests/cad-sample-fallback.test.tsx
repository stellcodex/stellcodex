import * as React from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { CadSampleFallback } from "../components/sample/CadSampleFallback";

test("graphics failure names the current browser session, not a server outage", () => {
  const html = renderToStaticMarkup(<CadSampleFallback reason="graphics" mode="part" />);
  assert.match(html, /Bu tarayıcı oturumunda 3B grafik desteği başlatılamadı/);
  assert.match(html, /Örnek parçanın hazır görseli gösteriliyor/);
  assert.doesNotMatch(html, /zamanında|sunucu|<button/i);
});

test("model loading and timeout retain distinct explanations", () => {
  const load = renderToStaticMarkup(<CadSampleFallback reason="load" mode="part" />);
  const timeout = renderToStaticMarkup(<CadSampleFallback reason="timeout" mode="part" />);
  assert.match(load, /açılırken bir hata/);
  assert.match(timeout, /zamanında açılamadı/);
  assert.match(load, /Sayfayı yenile ve tekrar dene/);
  assert.match(timeout, /Sayfayı yenile ve tekrar dene/);
  assert.notEqual(load, timeout);
});

test("all assembly fallbacks label the picture as a single part", () => {
  for (const reason of ["graphics", "load", "timeout"] as const) {
    const html = renderToStaticMarkup(<CadSampleFallback reason={reason} mode="assembly" />);
    assert.match(html, /tek parçaya aittir; montaj görüntüsü değildir/);
    assert.doesNotMatch(html, /href=|ölçüldü/);
  }
});
