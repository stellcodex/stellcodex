import { resolveServerApiBase } from "../lib/auth/session";
import { sectionCoordinate, stepZoomDistance } from "../lib/viewer/controls";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as React from "react";
import * as ts from "typescript";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
import { proxy } from "../proxy";

import { AdminAuditTable } from "../components/admin/AdminAuditTable";
import { AdminHealthPanel } from "../components/admin/AdminHealthPanel";
import { AdminQueuesTable } from "../components/admin/AdminQueuesTable";
import { AttentionPanel } from "../components/dashboard/AttentionPanel";
import { UploadDropzone } from "../components/dashboard/UploadDropzone";
import { FileMetaCard } from "../components/files/FileMetaCard";
import { VersionsTable } from "../components/files/VersionsTable";
import { WorkflowSummaryCard } from "../components/files/WorkflowSummaryCard";
import { ApprovalPanel } from "../components/intelligence/ApprovalPanel";
import { DecisionPanel } from "../components/intelligence/DecisionPanel";
import { ExplorerFilePane } from "../components/projects/ExplorerFilePane";
import { ProjectFilesTable } from "../components/projects/ProjectFilesTable";
import { ProjectTable } from "../components/projects/ProjectTable";
import { ViewerEntry } from "../components/viewer/ViewerEntry";
import { ViewerIntelligencePanel } from "../components/product/ViewerIntelligencePanel";
import { UploadProcessingError, resolveStepUploadFilename, retryUploadProcessing, uploadFile } from "../lib/api/files";
import { checkMergedUploadContracts } from "./upload-merge-contracts";
import { shouldHandleSessionExpiry } from "../lib/api/fetch";
import { googleStartPath, probeGoogleAvailability } from "../lib/auth/googleAvailability";
import { sanitizeNextPath } from "../lib/auth/session";
import { appShellRootClassName } from "../components/shell/AppShell";
import { getSidebarWidthClass, getWorkspaceNavItems, isWorkspaceNavActive, sidebarActiveItemClassName } from "../components/shell/AppSidebar";
import type { RawFileDetail } from "../lib/contracts/files";
import type { DecisionRecord } from "../lib/contracts/ui";
import { mapAdminAudit, mapAdminHealth } from "../lib/mappers/adminMappers";
import { mapSessionUser } from "../lib/mappers/authMappers";
import { countOccurrenceNodes, mapFileRecord, mapFileVersionRecord, mapViewerModel } from "../lib/mappers/fileMappers";
import { mapPublicShareRecord, mapPublicShareTerminalState } from "../lib/mappers/shareMappers";

const frontendRoot = path.resolve(__dirname, "..");
const appRoot = path.join(frontendRoot, "app");

const rawFile: RawFileDetail = {
  file_id: "scx_test-file-id",
  original_name: "fixture.step",
  kind: "3d",
  mode: "brep",
  created_at: "2026-03-16T12:00:00Z",
  content_type: "model/step",
  size_bytes: 4096,
  status: "ready",
  visibility: "private",
  thumbnail_url: null,
  preview_url: null,
  preview_urls: [],
  gltf_url: "/api/v1/files/scx_test-file-id/gltf",
  original_url: "/api/v1/files/scx_test-file-id/content",
  part_count: 3,
  error: null,
};

const decision: DecisionRecord = {
  sessionId: "session-id",
  fileId: "scx_test-file-id",
  stateCode: "S5",
  stateLabel: "Awaiting Approval",
  approvalRequired: true,
  riskFlags: ["draft_below_min"],
  manufacturingMethod: "cnc",
  mode: "brep",
  confidence: 0.83,
  ruleVersion: "v1.2.3",
  explanations: [
    {
      ruleId: "DRAFT_BELOW_MIN",
      triggered: true,
      severity: "HIGH",
      reference: "rule_configs:draft_below_min",
      reasoning: "Minimum draft is below threshold.",
    },
  ],
};

const mappedVersion = mapFileVersionRecord({
  id: "version-1",
  file_id: "scx_test-file-id",
  version_number: 3,
  created_at: "2026-03-16T12:00:00Z",
  created_by: "user-1",
  status: "ready",
  original_name: "fixture-v3.step",
  content_type: "model/step",
  size_bytes: 8192,
  is_current: true,
  metadata: { rule_version: "v1.2.3" },
});

function readAllSourceFiles(root: string): string {
  const entries = fs.readdirSync(root, { withFileTypes: true });
  return entries
    .flatMap((entry) => {
      const nextPath = path.join(root, entry.name);
      if (entry.isDirectory()) {
        return readAllSourceFiles(nextPath);
      }
      if (!/\.(ts|tsx|css)$/.test(entry.name)) {
        return "";
      }
      return fs.readFileSync(nextPath, "utf8");
    })
    .join("\n");
}

function readWorkspaceSource() {
  return [
    path.join(frontendRoot, "app"),
    path.join(frontendRoot, "components"),
    path.join(frontendRoot, "lib"),
    path.join(frontendRoot, "styles"),
  ]
    .map((segment) => readAllSourceFiles(segment))
    .join("\n");
}

class UploadRequestFixture {
  static current: UploadRequestFixture;
  private onProgress?: (event: { lengthComputable: boolean; loaded: number; total: number }) => void;
  upload = { addEventListener: (_: string, listener: NonNullable<UploadRequestFixture["onProgress"]>) => {
    this.onProgress = listener;
  } };
  onload?: () => void;
  status = 0;
  response: unknown;

  constructor() {
    UploadRequestFixture.current = this;
  }

  open() {}
  send() {}

  finishTransfer() {
    this.onProgress?.({ lengthComputable: true, loaded: 4096, total: 4096 });
  }

  respond(status: number, body: unknown) {
    this.status = status;
    this.response = body;
    this.onload?.();
  }
}

async function checkUploadConfirmation() {
  const native = globalThis.XMLHttpRequest;
  globalThis.XMLHttpRequest = UploadRequestFixture as unknown as typeof XMLHttpRequest;
  try {
    const file = new File(["STEP"], "fixture.step");
    const progress: number[] = [];
    const start = () => {
      progress.length = 0;
      const upload = uploadFile(file, { onProgress: ({ progress: value }) => progress.push(value) });
      UploadRequestFixture.current.finishTransfer();
      assert.deepEqual(progress, [99]);
      return upload;
    };

    const accepted = start();
    UploadRequestFixture.current.respond(200, { file_id: rawFile.file_id, status: "queued" });
    assert.deepEqual(await accepted, { file_id: rawFile.file_id });
    assert.deepEqual(progress, [99, 100]);

    const invalid = start();
    UploadRequestFixture.current.respond(200, { file_id: "   " });
    await assert.rejects(invalid, /did not include a file_id/);
    assert.deepEqual(progress, [99]);

    const unavailable = start();
    UploadRequestFixture.current.respond(503, {
      detail: { code: "processing_unavailable", message: "Queue unavailable", file_id: rawFile.file_id },
    });
    await assert.rejects(
      unavailable,
      (error) => error instanceof UploadProcessingError && error.fileId === rawFile.file_id,
    );
    assert.deepEqual(progress, [99]);
  } finally {
    globalThis.XMLHttpRequest = native;
  }
}

async function checkRetryKeepsFileIdentity() {
  const native = globalThis.fetch;
  let retries = 0;
  globalThis.fetch = async (input, init) => {
    retries++;
    assert.ok(String(input).endsWith(`/files/${rawFile.file_id}/complete`));
    assert.equal(init?.method, "POST");
    assert.equal(init?.body, "{}");
    assert.equal(new Headers(init?.headers).get("content-type"), "application/json");
    return Response.json({ file_id: rawFile.file_id, status: "queued" });
  };
  try {
    assert.equal((await retryUploadProcessing(rawFile.file_id)).file_id, rawFile.file_id);
    assert.equal(retries, 1);
  } finally {
    globalThis.fetch = native;
  }
}

const checks: Array<[string, () => void | Promise<void>]> = [
  ["server auth keeps using the trusted backend when the public port differs", () => {
    assert.equal(resolveServerApiBase("http://localhost:3420", "http://backend:8000"), "http://backend:8000/api/v1");
    assert.equal(resolveServerApiBase("https://stellcodex.example", "https://api.stellcodex.example/api/v1"), "https://api.stellcodex.example/api/v1");
    assert.notEqual(resolveServerApiBase("https://stellcodex.example", "https://name:pass@untrusted.invalid"), "https://untrusted.invalid/api/v1");
  }],
  ["mobile STEP download keeps its CAD classification", async () => {
    assert.equal(await resolveStepUploadFilename(new File(["ISO-10303-21;\nHEADER;"], "lavabo.STEP.txt")), "lavabo.STEP");
    assert.equal(await resolveStepUploadFilename(new File(["ordinary notes"], "notes.txt")), "notes.txt");
    await assert.rejects(resolveStepUploadFilename(new File(["not geometry"], "wrong.stp.txt")), /no STEP header/);
  }],
  ["viewer zoom buttons and section bounds", () => {
    assert.equal(stepZoomDistance(10, 10, "in"), 8);
    assert.equal(stepZoomDistance(10, 10, "out"), 12.5);
    assert.equal(stepZoomDistance(0.3, 10, "in"), 0.3);
    assert.equal(stepZoomDistance(200, 10, "out"), 200);
    assert.equal(sectionCoordinate(2, 12, 50), 7);
    assert.equal(sectionCoordinate(2, 12, -5), 2);
    assert.equal(sectionCoordinate(2, 12, 110), 12);
  }],
  ["admin health renders mixed component and metric values independently", () => {
    const items = mapAdminHealth({
      api: "ok", db: "ok", redis: "fail", rq: "fail", worker: "unknown",
      storage: "ok", queue_depth: null, failed_jobs: 0, checked_at: "2026-12-12T10:00:00Z",
    });
    const html = renderToStaticMarkup(<AdminHealthPanel items={items} />);
    assert.match(html, /Queue depth/);
    assert.match(html, /Unavailable/);
    assert.match(html, /Failed jobs/);
    assert.match(html, />0</);
    assert.match(html, />redis</);
    assert.doesNotMatch(html, /checked_at|2026-12-12/);
  }],
  ["Google availability checks the browser route and only accepts the Google authorization redirect", async () => {
    const origin = "https://stellcodex.example";
    const ok = await probeGoogleAvailability(origin, async (target, init) => {
      assert.equal(String(target), origin + googleStartPath("/dashboard"));
      assert.equal(init?.redirect, "manual");
      assert.equal(init?.cache, "no-store");
      return new Response(null, { status: 302, headers: { location: "https://accounts.google.com/o/oauth2/v2/auth" } });
    });
    assert.deepEqual(ok, { available: true, message: null });
    const routedAway = await probeGoogleAvailability(origin, async () =>
      new Response(null, { status: 302, headers: { location: "/sign-in" } }));
    assert.equal(routedAway.available, false);
    const missing = await probeGoogleAvailability(origin, async () => new Response(null, { status: 404 }));
    assert.equal(missing.available, false);
    assert.match(missing.message ?? "", /not connected/);
  }],
  ["Google availability stops waiting for an unreachable upstream", async () => {
    const keepAlive = setTimeout(() => {}, 1000);
    try {
      const result = await probeGoogleAvailability("https://stellcodex.example", async (_target, init) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
        }), 10);
      assert.equal(result.available, false);
      assert.match(result.message ?? "", /could not be reached/);
    } finally {
      clearTimeout(keepAlive);
    }
  }],
  ["upload waits for a confirmed processing intake", checkUploadConfirmation],
  ["processing retry uses the stored file without reuploading", checkRetryKeepsFileIdentity],
  ["merged upload preserves Main errors, timeout, cancellation and candidate recovery", checkMergedUploadContracts],
  ["member dashboard does not depend on administrative APIs, including through local imports", () => {
    const entry = path.join(appRoot, "(app)", "dashboard", "page.tsx");
    const options: ts.CompilerOptions = {
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      baseUrl: path.dirname(frontendRoot),
      paths: { "@/*": ["src/*"] },
    };
    const seen = new Set<string>();
    const pending = [entry];
    while (pending.length) {
      const file = pending.pop()!;
      if (seen.has(file)) continue;
      seen.add(file);
      const rel = path.relative(frontendRoot, file).split(path.sep).join("/");
      assert.doesNotMatch(
        rel,
        /^(?:components\/admin\/|lib\/api\/admin\.|lib\/hooks\/useAdmin|lib\/mappers\/adminMappers\.)/,
        `Administrative dependency reachable from member dashboard: ${rel}`,
      );
      const imports = ts.preProcessFile(fs.readFileSync(file, "utf8"), true, true).importedFiles;
      for (const imported of imports) {
        const target = ts.resolveModuleName(imported.fileName, file, options, ts.sys).resolvedModule?.resolvedFileName;
        if (target && target.startsWith(frontendRoot + path.sep) && /(?<!\.d)\.tsx?$/.test(target)) {
          pending.push(target);
        }
      }
    }
    const screen = path.join(frontendRoot, "components/dashboard/DashboardScreen.tsx");
    assert.ok(seen.has(screen), "Dashboard screen must be exercised by the import check");
    const source = fs.readFileSync(screen, "utf8");
    assert.match(source, /onRetryProcessing=\{retryProcessing\}/);
    assert.match(source, /listFiles\(/);
    assert.match(source, /useProjects\(/);
    const shell = fs.readFileSync(path.join(frontendRoot, "components/shell/AppShell.tsx"), "utf8");
    assert.match(shell, /pathname === "\/dashboard" && session\.role === "admin" \? <AdminDashboardOps/);
  }],
  ["member and admin login links share Google but do not grant a role", () => {
    const source = fs.readFileSync(path.join(frontendRoot, "components/auth/SignInScreen.tsx"), "utf8");
    const adminLayout = fs.readFileSync(path.join(appRoot, "(app)", "admin", "layout.tsx"), "utf8");
    assert.ok(source.includes('href="/sign-in"'));
    assert.ok(source.includes('href="/sign-in?next=%2Fadmin"'));
    assert.ok(source.includes("googleStartPath(nextPath)"));
    assert.ok(source.includes("googleNavigation.current = true"));
    assert.ok(source.includes('window.addEventListener("pageshow", restore)'));
    assert.ok(adminLayout.includes('session.role !== "admin"'));
  }],

  ["admin overview keeps operations links separate from health loading or failure", () => {
    const source = fs.readFileSync(path.join(frontendRoot, "components/admin/AdminOverviewScreen.tsx"), "utf8");
    assert.doesNotMatch(source, /if \((loading|error)\) return/);
    for (const target of ["/admin/users", "/admin/queues", "/admin/audit"]) assert.ok(source.includes(target));
  }],
  ["public-file-identity", () => {
  const mapped = mapFileRecord({
    ...rawFile,
    revision_id: "internal-revision",
    storage_key: "s3/private/object",
  } as typeof rawFile & { revision_id: string; storage_key: string });

  const serialized = JSON.stringify(mapped);
  assert.equal(mapped.fileId, rawFile.file_id);
  assert.equal("revision_id" in (mapped as unknown as Record<string, unknown>), false);
  assert.equal(serialized.includes("internal-revision"), false);
  assert.equal(serialized.includes("storage_key"), false);
  }],

  ["no-storage-leak", () => {
  const mapped = mapAdminAudit({
    id: "audit-1",
    event_type: "share.created",
    actor_user_id: "user-1",
    actor_anon_sub: null,
    file_id: "scx_test-file-id",
    created_at: "2026-03-16T12:00:00Z",
    data: {
      bucket: "private-bucket",
      object_key: "secret/path",
      storage_key: "secret/path-2",
      safe: "value",
    },
  });

  assert.deepEqual(mapped.data, { safe: "value" });
  }],

  ["viewer-occurrence-count", () => {
  const count = countOccurrenceNodes([
    {
      id: "assembly-1",
      occurrenceId: "assembly-1",
      partId: "assembly-1",
      label: "Assembly",
      kind: "assembly",
      partCount: 0,
      gltfNodes: [],
      children: [
        {
          id: "occ-1",
          occurrenceId: "occ-1",
          partId: "part-1",
          label: "Part 1",
          kind: "part",
          partCount: 1,
          gltfNodes: ["mesh-a", "mesh-b", "mesh-c"],
          children: [],
        },
        {
          id: "occ-2",
          occurrenceId: "occ-2",
          partId: "part-2",
          label: "Part 2",
          kind: "part",
          partCount: 1,
          gltfNodes: ["mesh-d"],
          children: [],
        },
      ],
    },
  ]);

  assert.equal(count, 2);
  }],

  ["succeeded file reaches viewer without another processing poll", () => {
    const viewer = mapViewerModel({
      file: { ...rawFile, status: "succeeded", kind: "doc" },
      status: { state: "succeeded", derivatives_available: [], progress_hint: "ready", progress_percent: 100 },
      manifest: null,
    });
    assert.equal(viewer.state, "ready");
  }],

  ["assembly-meta-required", () => {
  const viewer = mapViewerModel({
    file: rawFile,
    status: {
      state: "succeeded",
      derivatives_available: ["gltf", "thumbnail"],
      progress_hint: "ready",
      progress_percent: 100,
    },
    manifest: {
      model_id: "scx_test-file-id",
      assembly_tree: [],
    },
  });

  assert.equal(viewer.state, "metadata_missing");
  }],

  ["share-expiry-410", () => {
  assert.equal(mapPublicShareTerminalState(410), "expired");
  }],

  ["share-revoke", () => {
  assert.equal(mapPublicShareTerminalState(403), "revoked");
  }],

  ["public-share-no-file-identity", () => {
  const mapped = mapPublicShareRecord({
    status: "ready",
    permission: "view",
    can_view: true,
    can_download: false,
    expires_at: "2026-03-16T12:00:00Z",
    content_type: "model/gltf-binary",
    original_filename: "fixture.glb",
    size_bytes: 1024,
    gltf_url: "/api/v1/share/token/gltf",
    original_url: null,
    file_id: "scx_hidden-id",
  } as {
    status: string;
    permission: string;
    can_view: boolean;
    can_download: boolean;
    expires_at: string;
    content_type: string;
    original_filename: string;
    size_bytes: number;
    gltf_url: string;
    original_url: null;
    file_id: string;
  });

  const serialized = JSON.stringify(mapped);
  assert.equal(serialized.includes("scx_hidden-id"), false);
  }],

  ["session-role-mapping", () => {
  const mapped = mapSessionUser({
    authenticated: true,
    role: "member",
    user: {
      id: "user-1",
      email: "member@example.com",
      full_name: "Member User",
      role: "member",
      auth_provider: "google",
      is_active: true,
      created_at: "2026-03-16T12:00:00Z",
      last_login_at: "2026-03-16T12:00:00Z",
    },
  });

  assert.deepEqual(mapped, {
    label: "Member User",
    role: "member",
    email: "member@example.com",
    fullName: "Member User",
    authProvider: "google",
  });
  }],

  ["sign-in-route-contract", () => {
  assert.equal(fs.existsSync(path.join(appRoot, "(public)", "sign-in", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(public)", "settings", "page.tsx")), false);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "settings", "page.tsx")), true);

  const rootPageSource = fs.readFileSync(path.join(appRoot, "page.tsx"), "utf8");
  const authSource = fs.readFileSync(path.join(frontendRoot, "lib", "server", "auth.ts"), "utf8");
  const proxySource = fs.readFileSync(path.join(frontendRoot, "proxy.ts"), "utf8");
  assert.equal(rootPageSource.includes('"/sign-in"') || rootPageSource.includes("SIGN_IN_ROUTE"), true);
  assert.equal(rootPageSource.includes('"/settings"'), false);
  assert.equal(authSource.includes('redirect("/settings")'), false);
  assert.equal(authSource.includes("SIGN_IN_ROUTE"), true);
  assert.equal(proxySource.includes("SIGN_IN_ROUTE"), true);
  assert.equal(proxySource.includes("/settings"), true);
  assert.equal(fs.existsSync(path.join(frontendRoot, "middleware.ts")), false);
  }],

  ["route-structure-contract", () => {
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "dashboard", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "projects", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "projects", "[projectId]", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "files", "[fileId]", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "files", "[fileId]", "viewer", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "files", "[fileId]", "versions", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "shares", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "admin", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(app)", "settings", "page.tsx")), true);
  assert.equal(fs.existsSync(path.join(appRoot, "(share)", "s", "[token]", "page.tsx")), true);
  }],

  ["access-control-route-contract", () => {
  const accessControlSource = fs.readFileSync(path.join(frontendRoot, "security", "access-control.source.json"), "utf8");
  const routePermissionsSource = fs.readFileSync(path.join(frontendRoot, "security", "route-permissions.json"), "utf8");
  assert.equal(accessControlSource.includes('"/viewer"'), true);
  assert.equal(routePermissionsSource.includes('"/viewer"'), true);
  }],

  ["safe-next-path-contract", () => {
  assert.equal(sanitizeNextPath("/dashboard"), "/dashboard");
  assert.equal(sanitizeNextPath("https://stellcodex.com/projects"), "/projects");
  assert.equal(sanitizeNextPath("//evil.example.com"), null);
  assert.equal(sanitizeNextPath("/sign-in"), null);
  }],

  ["session-expiry-routing-contract", () => {
  assert.equal(shouldHandleSessionExpiry("/projects", 401), true);
  assert.equal(shouldHandleSessionExpiry("/files/scx_test-file-id", 403), false);
  assert.equal(shouldHandleSessionExpiry("/admin/queues", 403), false);
  assert.equal(shouldHandleSessionExpiry("/admin/queues/failed", 403), false);
  assert.equal(shouldHandleSessionExpiry("/auth/login", 401), false);
  assert.equal(shouldHandleSessionExpiry("/auth/register", 401), false);
  assert.equal(shouldHandleSessionExpiry("/s/token", 403), false);
  }],

  ["sidebar-collapsible-contract", () => {
  assert.notEqual(getSidebarWidthClass(true), getSidebarWidthClass(false));
  assert.match(getSidebarWidthClass(true), /w-\[/);
  assert.match(getSidebarWidthClass(false), /w-\[/);
  }],

  ["sidebar-active-nav-readable", () => {
  assert.equal(sidebarActiveItemClassName.includes("foreground-strong"), true);
  assert.equal(sidebarActiveItemClassName.includes("accent-foreground"), false);
  assert.equal(sidebarActiveItemClassName.includes("accent-default"), false);
  }],

  ["workspace navigation follows the member role and active viewer route", () => {
    assert.equal(getWorkspaceNavItems("member").some((entry) => entry.href === "/admin"), false);
    assert.equal(getWorkspaceNavItems(undefined).some((entry) => entry.href === "/admin"), false);
    assert.equal(getWorkspaceNavItems("admin").some((entry) => entry.href === "/admin"), true);
    assert.equal(isWorkspaceNavActive("/files/scx_example/viewer", "/viewer"), true);
    assert.equal(isWorkspaceNavActive("/files/scx_example/viewer", "/files"), false);
    assert.equal(isWorkspaceNavActive("/files/scx_example", "/files"), true);
    assert.equal(isWorkspaceNavActive("/files/scx_example", "/viewer"), false);
    assert.equal(isWorkspaceNavActive("/projects/123", "/projects"), true);
  }],

  ["viewer without a model offers file selection and upload", () => {
    const viewer = fs.readFileSync(path.join(appRoot, "viewer", "page.tsx"), "utf8");
    const entry = fs.readFileSync(path.join(frontendRoot, "components", "viewer", "ViewerEntry.tsx"), "utf8");
    const dashboard = fs.readFileSync(path.join(frontendRoot, "components", "dashboard", "DashboardScreen.tsx"), "utf8");
    const files = fs.readFileSync(path.join(appRoot, "(app)", "files", "page.tsx"), "utf8");
    assert.ok(files.includes("RecentFilesTable"));
    assert.ok(viewer.includes("<ViewerEntry />"));
    // #60 supersedes the old dashboard redirect: select and upload in Viewer.
    assert.ok(entry.includes('href="#dosya-yukle"'));
    assert.ok(entry.includes("<ViewerUpload />"));
    assert.ok(entry.includes("readyModels"));
    assert.ok(entry.includes("/viewer`"));
    assert.ok(dashboard.includes('id="model-upload"'));
    assert.ok(!viewer.includes("Provide a file_id"));
  }],

  ["simple browser workspace keeps upload and genuine 3D tools easy to find", () => {
    const read = (...pieces: string[]) => fs.readFileSync(path.join(frontendRoot, "components", ...pieces), "utf8");
    assert.ok(read("dashboard", "UploadDropzone.tsx").includes("Choose file"));
    assert.ok(!read("dashboard", "UploadDropzone.tsx").includes('role="button"'));
    const toolbar = read("viewer", "ViewerToolbar.tsx");
    assert.ok(toolbar.includes(">More</summary>"));
    assert.ok(!toolbar.includes("{file.fileId}</span>"));
    const canvas = read("viewer", "ViewerCanvas.tsx");
    for (const label of ["Zoom in", "Zoom out", "Section position"]) assert.ok(canvas.includes(label));
  }],

  ["sidebar-required-sections", () => {
  const sidebarSource = fs.readFileSync(path.join(frontendRoot, "components", "shell", "AppSidebar.tsx"), "utf8");
  for (const label of ["Dashboard", "Projects", "Files", "Viewer", "Shares", "Admin", "Settings"]) {
    assert.equal(sidebarSource.includes(label), true);
  }
  }],

  ["white-shell-contract", () => {
  const tokensSource = fs.readFileSync(path.join(frontendRoot, "styles", "tokens.css"), "utf8");
  const globalsSource = fs.readFileSync(path.join(appRoot, "globals.css"), "utf8");
  assert.equal(appShellRootClassName.includes("bg-white"), true);
  assert.match(tokensSource, /--background-canvas:\s*#ffffff/i);
  assert.match(tokensSource, /--background-shell:\s*#ffffff/i);
  assert.equal(globalsSource.includes("radial-gradient"), false);
  assert.match(globalsSource, /background:\s*#ffffff/i);
  }],

  ["no-localstorage-bearer-workspace-dependency", () => {
  const source = readWorkspaceSource();
  assert.equal(source.includes("localStorage"), false);
  assert.equal(source.includes("Authorization"), false);
  assert.equal(source.includes("Bearer "), false);
  }],

  ["decision-panel-fields", () => {
  const html = renderToStaticMarkup(<DecisionPanel decision={decision} />);
  assert.match(html, /Manufacturing method/);
  assert.match(html, /cnc/);
  assert.match(html, /Mode/);
  assert.match(html, /brep/);
  assert.match(html, /Confidence/);
  assert.match(html, /0\.830/);
  assert.match(html, /Rule version/);
  assert.match(html, /v1\.2\.3/);
  }],

  ["approval-state-visibility", () => {
  const requiredHtml = renderToStaticMarkup(
    <ApprovalPanel
      decision={decision}
      onApprove={async () => undefined}
      onReject={async () => undefined}
    />,
  );
  const skippedHtml = renderToStaticMarkup(
    <ApprovalPanel
      decision={{ ...decision, approvalRequired: false }}
      onApprove={async () => undefined}
      onReject={async () => undefined}
    />,
  );

  assert.match(requiredHtml, /Approve/);
  assert.match(requiredHtml, /Reject/);
  assert.match(skippedHtml, /No approval required/);
  }],

  ["project-file-actions", () => {
  const html = renderToStaticMarkup(
    <ProjectFilesTable
      files={[
        {
          fileId: "scx_test-file-id",
          originalFilename: "fixture.step",
          status: "ready",
          kind: "3d",
          mode: "brep",
          createdAt: "2026-03-16T12:00:00Z",
        },
      ]}
      onShare={() => undefined}
    />,
  );

  assert.match(html, /Versions/);
  assert.match(html, /Viewer/);
  assert.match(html, /Share/);
  }],

  ["viewer-intelligence-sections", () => {
  const html = renderToStaticMarkup(
    <ViewerIntelligencePanel
      decision={decision}
      decisionError={null}
      decisionLoading={false}
      inputsLoading={false}
      onRetryDecision={() => undefined}
      dfm={null}
      dfmError={null}
      fields={[]}
      fileCreatedAt="2026-03-16T12:00:00Z"
      fileStateMessage="Viewer data is ready."
      fileStatus="ready"
      inputsError={null}
      onApprove={async () => undefined}
      onChange={() => undefined}
      onReject={async () => undefined}
      onSubmit={async () => true}
      rerunSupported={false}
      shareCount={1}
      values={{}}
    />,
  );

  assert.match(html, /State/);
  assert.match(html, /Required Inputs/);
  assert.match(html, /Decision/);
  assert.match(html, /Risks/);
  assert.match(html, /DFM Report/);
  assert.match(html, /Activity and evidence/);
  assert.match(html, /Approval/);
  }],

  ["viewer outage hides stale approval controls but keeps file evidence visible", () => {
    const base = {
      dfm: null,
      dfmError: null,
      fields: [{ key: "material", label: "Material", inputType: "text", required: true }],
      fileCreatedAt: "2026-03-16T12:00:00Z",
      fileStateMessage: "Viewer data is ready.",
      fileStatus: "ready",
      inputsError: null,
      inputsLoading: false,
      onApprove: async () => undefined,
      onChange: () => undefined,
      onReject: async () => undefined,
      onRetryDecision: () => undefined,
      onSubmit: async () => true,
      rerunSupported: false,
      shareCount: 1,
      values: {},
    };
    for (const oldDecision of [null, decision, { ...decision, approvalRequired: false }]) {
      const html = renderToStaticMarkup(
        <ViewerIntelligencePanel {...base}
          decision={oldDecision}
          decisionError="Decision unavailable. Current approval cannot be verified."
          decisionLoading={false}
        />,
      );
      assert.match(html, /Viewer data is ready/);
      assert.match(html, /Activity and evidence/);
      assert.match(html, /Approval status unknown/);
      assert.match(html, /Retry decision/);
      assert.doesNotMatch(html, /No approval required|>pass<|>Approve<|>Reject<|Submit inputs/);
    }
    const pending = renderToStaticMarkup(
      <ViewerIntelligencePanel {...base} decision={decision} decisionError={null} decisionLoading />,
    );
    assert.match(pending, /Checking the current decision/);
    assert.doesNotMatch(pending, />Approve<|>Reject<|Submit inputs/);
    const recovered = renderToStaticMarkup(
      <ViewerIntelligencePanel {...base} decision={decision} decisionError={null} decisionLoading={false} />,
    );
    assert.match(recovered, />Approve</);
    assert.match(recovered, />Reject</);
    assert.match(recovered, /Submit inputs/);
    assert.doesNotMatch(recovered, /Retry decision|Approval status unknown/);
  }],

  ["dashboard basic render", () => {
  const html = renderToStaticMarkup(
    <div>
      <UploadDropzone onUpload={async () => undefined} uploads={[]} />
      <AttentionPanel files={[mapFileRecord(rawFile)]} />
    </div>,
  );

  assert.match(html, /Upload a file/);
  assert.match(html, /Choose file/);
  assert.match(html, /Attention queue/);
  }],

  ["file detail basic render", () => {
  const html = renderToStaticMarkup(
    <div>
      <FileMetaCard file={mapFileRecord(rawFile)} projectName="Fixture Project" />
      <WorkflowSummaryCard decision={decision} dfm={null} shareCount={1} status="ready" />
      <VersionsTable items={[mappedVersion]} supported />
    </div>,
  );

  assert.match(html, /File metadata/);
  assert.match(html, /Workflow summary/);
  assert.match(html, /fixture-v3\.step/);
  assert.match(html, /Current/);
  }],

  ["admin pages basic render", () => {
  const html = renderToStaticMarkup(
    <div>
      <AdminHealthPanel items={[{ component: "api", status: "ok" }]} />
      <AdminQueuesTable queues={[{ name: "cad", queuedCount: 1, startedCount: 0, failedCount: 0 }]} />
      <AdminAuditTable
        items={[
          {
            id: "audit-1",
            eventType: "upload.created",
            actorUserId: "user-1",
            actorAnonSub: null,
            fileId: "scx_test-file-id",
            data: { safe: "value" },
            createdAt: "2026-03-16T12:00:00Z",
          },
        ]}
      />
    </div>,
  );

  assert.match(html, /Platform health/);
  assert.match(html, /Queue/);
  assert.match(html, /Event/);
  assert.equal(html.includes("private-bucket"), false);
  assert.equal(html.includes("object_key"), false);
  }],

  ["production OAuth begins on the callback host, preserving the requested page", async () => {
    const bare = await proxy(new NextRequest("https://stellcodex.com/sign-in?next=%2Fprojects"));
    assert.equal(bare.status, 307);
    assert.equal(bare.headers.get("location"), "https://www.stellcodex.com/sign-in?next=%2Fprojects");
    for (const origin of ["https://www.stellcodex.com", "http://localhost:3010", "https://preview.example.test"]) {
      const response = await proxy(new NextRequest(`${origin}/sign-in`));
      assert.equal(response.headers.get("location"), null);
    }
    const post = await proxy(new NextRequest("https://stellcodex.com/sign-in", { method: "POST" }));
    assert.equal(post.headers.get("location"), null);
  }],

  ["viewer keeps new uploads on the same screen", () => {
    const html = renderToStaticMarkup(<ViewerEntry />);
    assert.match(html, /href="#dosya-yukle"/);
    assert.match(html, /id="dosya-yukle"/);
    assert.doesNotMatch(html, /href="\/dashboard"/);
    const entrySource = fs.readFileSync(path.join(frontendRoot, "components/viewer/ViewerUpload.tsx"), "utf8");
    assert.match(entrySource, /cause instanceof UploadProcessingError/);
    assert.match(entrySource, /retryUploadProcessing\(retryId\)/);
    assert.match(entrySource, /setFile\(null\)/);
  }],

  ["project folders open the real project route", () => {
    const html = renderToStaticMarkup(<ProjectTable projects={[{ projectId: "test/project", name: "Örnek proje", fileCount: 2, updatedAt: null, files: [] }]} />);
    assert.match(html, /Proje klasörleri/);
    assert.match(html, /href="\/projects\/test%2Fproject"/);
    assert.match(html, /2 dosya/);
    assert.doesNotMatch(html, /test\/project/);
  }],

  ["explorer opens with real file rows and no speculative actions", () => {
    const html = renderToStaticMarkup(<ExplorerFilePane files={[{ fileId: "fixture-id", originalFilename: "Hazır.model.step", status: "ready", kind: "3d", mode: null, createdAt: null }]} onShare={() => undefined} />);
    assert.match(html, /Hazır.model.step/);
    assert.match(html, /aria-controls="explorer-details"/);
    assert.match(html, /Listeden bir dosya seç/);
    assert.doesNotMatch(html, /href="[^"]*fixture-id|>3B aç<|>Paylaş</);
  }],

  ["viewer-route-shell-contract", () => {
  const viewerRouteSource = fs.readFileSync(path.join(appRoot, "viewer", "page.tsx"), "utf8");
  assert.equal(viewerRouteSource.includes("AppShell"), true);
  assert.equal(viewerRouteSource.includes("ViewerWorkspace"), true);
  }],

  ["settings-provider-hidden", () => {
  const settingsSource = fs.readFileSync(path.join(frontendRoot, "components", "settings", "SettingsScreen.tsx"), "utf8");
  assert.equal(settingsSource.includes("Auth provider"), false);
  }],

  ["share-surface-no-fake-fallbacks", () => {
  const shareTableSource = fs.readFileSync(path.join(frontendRoot, "components", "shares", "ShareTable.tsx"), "utf8");
  const shareDialogSource = fs.readFileSync(path.join(frontendRoot, "components", "shares", "ShareDialog.tsx"), "utf8");
  assert.equal(shareTableSource.includes('"Derived"'), false);
  assert.equal(shareDialogSource.includes("enabled later"), false);
  assert.equal(shareDialogSource.includes("future comment scope"), false);
  }],

  ["share-inventory-no-arbitrary-cap", () => {
  const useSharesSource = fs.readFileSync(path.join(frontendRoot, "lib", "hooks", "useShares.ts"), "utf8");
  assert.equal(useSharesSource.includes("slice(0, 50)"), false);
  }],
];

async function main() {
  let failures = 0;
  for (const [name, check] of checks) {
    try {
      await check();
      console.log(`ok - ${name}`);
    } catch (error) {
      failures += 1;
      console.error(`not ok - ${name}`);
      console.error(error);
    }
  }

  console.log(`tests: ${checks.length}`);
  if (failures > 0) {
    console.error(`failures: ${failures}`);
    process.exit(1);
  }
}

void main();
