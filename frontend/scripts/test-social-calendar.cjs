process.env.TS_NODE_PROJECT = "tsconfig.test.json";
require("ts-node/register/transpile-only");
require("tsconfig-paths/register");
const assert = require("node:assert/strict");
const React = require("react");
const { renderToStaticMarkup } = require("react-dom/server");
const Calendar = require("../src/components/admin/SocialCalendar").default;
const now = Date.now;
try {
  Date.now = () => Date.parse("2026-01-31T21:00:00Z");
  const rows = [-1, 0].map((offset) => ({
    id: String(offset),
    planned: Date.now() + offset,
    channel: "x",
    status: "draft",
    text: "test",
  }));
  const html = renderToStaticMarkup(React.createElement(Calendar, { rows }));
  assert.match(html, /Şubat 2026/);
  assert.match(html, /#post-0/);
  assert.match(html, /00:00/);
  assert.doesNotMatch(html, /#post--1/);
  console.log("Istanbul month boundary OK");
} finally {
  Date.now = now;
}
