import type { Interaction, Entry } from "./listening";
import { sentiment } from "./listening";
import { channels, channelNames, type Post } from "./social";
import { strToU8, zipSync } from "fflate";

export function activity(
  posts: Omit<Post, "upload">[],
  inbox: Interaction[],
  from: number,
  to: number,
) {
  const during = (at: number) => at >= from && at < to;
  return channels.map((channel) => {
    const items = inbox.filter(
      (r) => r.source === channel && during(Date.parse(r.time)),
    );
    const answers = items.filter(
      (r) => r.answeredAt >= Date.parse(r.time) && r.answeredAt < to,
    );
    const minutes = answers.reduce(
      (total, r) => total + (r.answeredAt - Date.parse(r.time)) / 60000,
      0,
    );
    return [
      channelNames[channel],
      posts.filter((p) => p.channel === channel && during(p.created)).length,
      posts.filter(
        (p) =>
          p.channel === channel &&
          during(p.completed) &&
          p.status === "published",
      ).length,
      items.filter((r) => !r.private).length,
      items.filter((r) => r.private).length,
      answers.length,
      answers.length ? Math.round(minutes / answers.length) : "—",
      items.filter((r) => sentiment(r.text) === "Olumsuz").length,
    ];
  });
}
export const headers = [
  "Platform",
  "Oluşturulan",
  "Yayın",
  "Açık etkileşim",
  "Özel mesaj",
  "Yanıt",
  "Ort. dakika",
  "Olumsuz tahmini",
];
export function topicShares(rows: Entry[]) {
  const counts = new Map<string, number>();
  for (const r of rows)
    if (r.topic) counts.set(r.topic, (counts.get(r.topic) ?? 0) + 1);
  const total = [...counts.values()].reduce((a, b) => a + b, 0);
  return [...counts]
    .sort((a, b) => b[1] - a[1])
    .map(([topic, count]) => ({
      topic,
      count,
      share: Math.round((count * 1000) / total) / 10,
    }));
}
type Matrix = (string | number)[][];
export function csv(rows: Matrix) {
  return (
    "\uFEFF" +
    rows
      .map((row) =>
        row
          .map((value) => {
            const s = String(value);
            return (
              '"' +
              (/^[\s]*[=+@-]/.test(s) ? "'" : "") +
              s.replace(/"/g, '""') +
              '"'
            );
          })
          .join(";"),
      )
      .join("\r\n")
  );
}
export function workbook(rows: Matrix) {
  const xml = (s: string) =>
    strToU8('<?xml version="1.0" encoding="UTF-8"?>' + s);
  const office =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const main = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const rel = (type: string, target: string) =>
    xml(
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="' +
        office +
        "/" +
        type +
        '" Target="' +
        target +
        '"/></Relationships>',
    );
  const cells = rows
    .map(
      (row) =>
        "<row>" +
        row
          .map((v) =>
            typeof v === "number"
              ? "<c><v>" + v + "</v></c>"
              : '<c t="inlineStr"><is><t>' +
                v
                  .replace(/&/g, "&amp;")
                  .replace(/</g, "&lt;")
                  .replace(/>/g, "&gt;") +
                "</t></is></c>",
          )
          .join("") +
        "</row>",
    )
    .join("");
  return zipSync({
    "[Content_Types].xml": xml(
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>',
    ),
    "_rels/.rels": rel("officeDocument", "xl/workbook.xml"),
    "xl/workbook.xml": xml(
      '<workbook xmlns="' +
        main +
        '" xmlns:r="' +
        office +
        '"><sheets><sheet name="Sosyal" sheetId="1" r:id="rId1"/></sheets></workbook>',
    ),
    "xl/_rels/workbook.xml.rels": rel("worksheet", "worksheets/sheet1.xml"),
    "xl/worksheets/sheet1.xml": xml(
      '<worksheet xmlns="' +
        main +
        '"><cols><col min="1" max="8" width="22" customWidth="1"/></cols><sheetData>' +
        cells +
        "</sheetData></worksheet>",
    ),
  });
}
