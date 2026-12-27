import { contextFor, intent } from "../components/admin/UnifiedChat";
import { machine, shellInput } from "../server/stellShell";
import {vaultChecks} from "./vaultChecks";
import { connect, input as connectionInput } from "../server/ownerConnections";
import { ids as providerIds } from "../lib/admin/connections";
import { workspacePath } from "../lib/server/studioWorkspace";
import { contents } from "../lib/server/studioArchive";
import { zipSync, strToU8 } from "fflate";
import { canOpenOwnerAdministration } from "../lib/admin/owner-access";
import { sendOwnerStellMessage } from "../lib/api/admin";
import { targets,validHeader,entryName } from "../components/viewer/batchTypes";
import { planFiles } from "../components/projects/organize";
import { labels, matches, fingerprint, readDriveIndex, canUploadTo, unconfirmedFiles } from "../components/projects/driveTools";
import {format} from "../components/viewer/format";
import { CadMenu } from "../components/viewer/CadMenu";
import { buildAssembly } from "../components/viewer/stepAssembly";
import { defaultUnit, drawingSvg, sectionPlane, visiblePoint, lengthLabel, canMakeSupplierSheet, unitBasis, SHEET_PIXELS, A4_LANDSCAPE_POINTS } from "../components/viewer/inspectionMath";
import { captureSize, fitRect, recordingMime, recordingExtension, safeCaptureName, MAX_RECORD_SECONDS } from "../components/viewer/captureMath";
import { drawingGeometry, measuredBounds, partRows, selectionMeshes } from "../components/viewer/inspectionGeometry";
import { BoxGeometry, Group, Mesh, MeshStandardMaterial, SphereGeometry } from "three";
import type { ViewerNodeRecord } from "../lib/contracts/ui";
import { uploadFile } from "../lib/api/files";
import { logout } from "../lib/api/auth";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import * as React from "react";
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
import { shouldHandleSessionExpiry } from "../lib/api/fetch";
import { sanitizeNextPath } from "../lib/auth/session";
import { appShellRootClassName } from "../components/shell/AppShell";
import { getSidebarWidthClass, sidebarActiveItemClassName } from "../components/shell/AppSidebar";
import type { RawFileDetail } from "../lib/contracts/files";
import type { DecisionRecord } from "../lib/contracts/ui";
import { mapAdminAudit } from "../lib/mappers/adminMappers";
import { mapSessionUser } from "../lib/mappers/authMappers";
import { countOccurrenceNodes, mapFileRecord, mapFileVersionRecord, mapViewerModel } from "../lib/mappers/fileMappers";
import { mapShareRecord, mapPublicShareRecord, mapPublicShareTerminalState } from "../lib/mappers/shareMappers";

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

const checks: Array<[string, () => void | Promise<void>]> = [
  ...vaultChecks,
  ["shell-session-isolation", () => {
    const session = "a".repeat(48);
    assert.notEqual(machine("1", session), machine("2", session));
    assert.notEqual(machine("1", session), machine("1", "b".repeat(48)));
    for(const action of ["list","stop"]) assert.ok(shellInput.safeParse({action,session}).success);
    assert.ok(shellInput.safeParse({action:"run",session,command:"pwd"}).success);
    assert.ok(!shellInput.safeParse({action:"run",session,command:"pwd",name:"other"}).success);
    for(const name of ["../x","/tmp/x","a/../x"]) assert.ok(!shellInput.safeParse({action:"download",session,name}).success);
    assert.ok(!shellInput.safeParse({action:"upload",session,name:"../a",data:""}).success);
  }],
  ["owner-provider-allowlist", () => {
    const base = { key: "dummy-key", action: "models" };
    assert.equal(connectionInput.safeParse({ ...base, service: "https://example.org" }).success, false);
    assert.equal(connectionInput.safeParse({ ...base, service: "openai", url: "https://example.org" }).success, false);
    assert.equal(connectionInput.safeParse({ ...base, service: "gemini", key: "bad\nheader" }).success, false);
  }],
  ["owner-provider-adapters", async () => {
    for (const service of providerIds) {
      const key = "dummy-key";
      const mock: typeof fetch = async (url, options) => {
        assert.equal(options.redirect, "error");
        assert.ok(!String(url).includes(key));
        assert.ok(!String(options.body).includes(key));
        const headers = new Headers(options.headers);
        const google = service === "gemini", claude = service === "anthropic";
        assert.equal(headers.get(google ? "x-goog-api-key" : claude ? "x-api-key" : "authorization"), google || claude ? key : "Bearer " + key);
        if (!options.body) return Response.json(google ? { models: [{name: "models/test", supportedGenerationMethods: ["generateContent"]}] } : {data: [{id: "test"}]});
        const body = JSON.parse(String(options.body));
        assert.equal(google ? body.contents[0].parts[0].text : body.messages[0].content, "hello");
        return Response.json(google ? {candidates: [{content: {parts: [{text:"ok"}]}}]} : claude ? {content:[{text:"ok"}]} : {choices:[{message:{content:"ok"}}]});
      };
      assert.deepEqual(await connect({service,key,action:"models"},mock),{models:service==="openrouter"?[]:["test"]});
      assert.deepEqual(await connect({service,key,action:"chat",model:"test",messages:[{role:"user",content:"hello"}]},mock),{reply:"ok"});
      const failure = await connect({service,key,action:"models"},async()=>new Response(key,{status:401}));
      assert.ok(failure.error && !failure.error.includes(key));
    }
  }],
  ["studio-test-storage-isolated", () => {
    const main = workspacePath(42, "main");
    assert.match(main, /^studio\/[a-f0-9]{64}\.json$/);
    assert.equal(workspacePath("42", "test"), main.replace("studio/", "studio-test/"));
    assert.notEqual(workspacePath(42, "test"), workspacePath(43, "test"));
  }],
  ["studio-repo-archive", () => {
    const files = contents(zipSync({
      "repo-sha/src/module.py": strToU8("print(42)"),
      "repo-sha/tests/assets.bin": new Uint8Array([0, 255])
    }));
    assert.equal(files.get("src/module.py")?.toString(), "print(42)");
    assert.deepEqual([...files.get("tests/assets.bin")!], [0, 255]);
    assert.throws(() => contents(zipSync({"repo-sha/../bad": strToU8("bad")})));
  }],

  ["owner-dashboard-gate", () => {
    const active = { authenticated: true, role: "admin" as const, user: {
      id: "owner", email: "owner@example.test", full_name: "Owner", role: "admin" as const,
      auth_provider: "google" as const, is_active: true, created_at: null, last_login_at: null,
    }};
    assert.equal(canOpenOwnerAdministration(active,"owner@example.test"),true);
    assert.equal(canOpenOwnerAdministration(active,undefined),false);
    assert.equal(canOpenOwnerAdministration(active,"different@example.test"),false);
    assert.equal(canOpenOwnerAdministration({...active, authenticated:false},"owner@example.test"),false);
    assert.equal(canOpenOwnerAdministration({...active, role:"member"},"owner@example.test"),false);
    assert.equal(canOpenOwnerAdministration({...active,user:{...active.user,is_active:false}},"owner@example.test"),false);
    assert.equal(canOpenOwnerAdministration({...active,user:{...active.user,auth_provider:"local"}},"owner@example.test"),false);
    assert.equal(canOpenOwnerAdministration({...active,user:{...active.user,role:"member"}},"owner@example.test"),false);
    const dashboard=fs.readFileSync(path.join(appRoot,"(app)","dashboard","page.tsx"),"utf8");
    assert.match(dashboard,/requireWorkspaceSession/);
    assert.match(dashboard,/canOpenOwnerAdministration/);
    assert.match(dashboard,/<OwnerControlPanel/);
    assert.match(dashboard,/<DashboardWorkspace/);
  }],
  ["logout does not report success for a rejected or unreachable server", async () => {
    const original = globalThis.fetch;
    try {
      globalThis.fetch = async (url, init) => {
        assert.match(String(url), /\/api\/v1\/auth\/logout$/);
        assert.equal(init?.method, "POST");
        assert.equal(init?.credentials, "include");
        return new Response(null, { status: 204 });
      };
      await logout();
      for (const status of [401, 403, 500, 503]) {
        globalThis.fetch = async () => new Response(null, { status });
        await assert.rejects(logout(), /doğrulanamadı/);
      }
      globalThis.fetch = async () => { throw new Error("offline"); };
      await assert.rejects(logout(), /offline/);
    } finally {
      globalThis.fetch = original;
    }
  }],
  ["owner-chat-api-contract", async () => {
    const original=globalThis.fetch;
    try {
      globalThis.fetch=async (url,init)=>{
        assert.match(String(url),/\/api\/v1\/stell-ai\/owner-chat$/);
        assert.equal(init?.method,"POST");assert.equal(init?.credentials,"include");
        assert.deepEqual(JSON.parse(String(init?.body)),{message:"Merhaba",session_id:"session-1"});
        return new Response(JSON.stringify({reply:"Merhaba",session_id:"session-1"}),{status:200});
      };
      assert.deepEqual(await sendOwnerStellMessage(" Merhaba ","session-1"),{reply:"Merhaba",session_id:"session-1"});
      await assert.rejects(sendOwnerStellMessage(" "));
      for(const status of [403,503]){
        globalThis.fetch=async()=>new Response(JSON.stringify({detail:"Unavailable"}),{status});
        await assert.rejects(sendOwnerStellMessage("Merhaba"),{status});
      }
    }finally{globalThis.fetch=original;}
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

  ["share UTC expiry with and without explicit offset", () => {
    const input = { id: "a", token: "t", permission: "download", expires_at: "2099-01-01T08:30:00.123456" };
    assert.equal(mapShareRecord(input, "").expiresAt, input.expires_at + "Z");
    const offset = input.expires_at + "+03:00";
    assert.equal(mapShareRecord({ ...input, expires_at: offset }, "").expiresAt, offset);
    assert.equal(mapShareRecord({ ...input, expires_at: "invalid" }, "").status, "expired");
  }],

  ["drive bulk preview retains suffix and rejects collisions", () => {
    const a = {id:"a",parent:"root",kind:"file",name:"test.v1.STP"};
    const b = {...a,id:"b",name:"parça-003.stp"};
    const [plan] = planFiles([a],[a,b],"Parça",false,3);
    assert.equal(plan.name,"Parça-003.STP"); assert.ok(plan.error);
    assert.equal(planFiles([a],[a],"",true,1)[0].folder,"STP");
  }],
  ["batch rejects mismatched formats and separates output names",()=>{assert.equal(validHeader("png",new Uint8Array([77,90])),false);assert.deepEqual(targets("test.EXE"),[]);assert.equal(entryName("../abc.pdf",1).includes("/"),false);assert.notEqual(entryName("x.pdf",1),entryName("x.pdf",2));}],
  ["drive index distinguishes unavailable data from a confirmed empty disk", () => {
    const empty = { used: 0, quota: 1000, items: [] };
    assert.deepEqual(readDriveIndex(empty), empty);
    for (const invalid of [null, {}, { ...empty, items: null }, { ...empty, quota: 0 },
      { ...empty, items: [{ id: "x" }] }, { ...empty, used: -1 }]) {
      assert.throws(() => readDriveIndex(invalid), /Invalid drive index/);
    }
  }],
  ["drive uploads require a verified existing non-trashed folder", () => {
    const index = readDriveIndex({ used: 4, quota: 1000, items: [
      { id: "folder", name: "Proje", kind: "folder", parent: "default", date: "2026-12-27" },
      { id: "bin", name: "Silinen", kind: "folder", parent: "default", date: "2026-12-27", trashed: true },
      { id: "file", name: "Part.step", kind: "file", parent: "default", date: "2026-12-27", size: 4 },
    ] });
    assert.equal(canUploadTo(undefined, "default"), false);
    assert.equal(canUploadTo(index, "default"), true);
    assert.equal(canUploadTo(index, "folder"), true);
    for (const id of ["bin", "file", "missing"]) assert.equal(canUploadTo(index, id), false);
  }],
  ["incoming files remain available unless the server acknowledged their file IDs", () => {
    assert.deepEqual(unconfirmedFiles(["a", "b", "c"], ["file-a", undefined, "file-c"]), ["b"]);
    assert.deepEqual(unconfirmedFiles(["a", "b"], []), ["a", "b"]);
    assert.deepEqual(unconfirmedFiles(["a"], ["file-a"]), []);
  }],
  ["drive label normalization", () => { assert.deepEqual(labels(" Kalıp , ,Kalıp, Mavi "), ["Kalıp", "Mavi"]); }],
  ["drive fingerprints exclude read failures and distinguish equal lengths", async () => {
    const a = await fingerprint(new Uint8Array([1,2]).buffer);
    const b = await fingerprint(new Uint8Array([1,3]).buffer);
    assert.deepEqual(matches([a,b,a,"",""]), [[0,2]]);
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
  assert.equal(rootPageSource.includes("redirect("), false);
  assert.match(rootPageSource, /href="\/ornek-cad"/);
  assert.equal(sanitizeNextPath("/login"), null);
  assert.equal(sanitizeNextPath("/\\example.org"), null);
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

  ["automatic file readers", () => {
    for(const ext of ["JPEG","jpg","GIF","png"]) assert.equal(format("x."+ext),"image");
    for(const ext of ["DWG","DXF"]) assert.equal(format("a.v1."+ext),"drawing");
    assert.equal(format("x.Pdf"),"pdf");
    assert.equal(format("x.glb"),"mesh");
    assert.equal(format("x.sldasm"),"mesh");
    assert.equal(format("x.SLDPRT"),"mesh");
    assert.equal(format("x.SLDDRW"),"drawing");
    assert.equal(format("x.step"),null);
    for (const ext of ["rar","zip","7z","tar"]) assert.equal(format("x."+ext),"archive");
    for (const ext of ["docx","pptx","xlsx"]) assert.equal(format("x."+ext),"office");
    assert.equal(format("x.exe"),null);
  }],
  ["sidebar-required-sections", () => {
  const sidebarSource = fs.readFileSync(path.join(frontendRoot, "components", "shell", "AppSidebar.tsx"), "utf8");
  assert.equal(sidebarSource.includes('href: "/viewer"'), false);
  assert.equal(sidebarSource.includes('href: "/shares"'),false);
  const drive = fs.readFileSync(path.join(frontendRoot,"components","projects","PersonalDrive.tsx"),"utf8");
  assert.ok(drive.includes("<DriveShare"));
  for (const label of ["Diskim", "Admin", "Settings"]) {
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

  ["a rejected upload never shows a stuck percentage", () => {
    const html = renderToStaticMarkup(<UploadDropzone uploads={[{
      localId: "rejected", fileName: "model.stp", progress: 99, status: "failed", error: "Geçersiz model"
    }]} onUpload={async () => undefined} />);
    assert.match(html, /Başarısız/);
    assert.match(html, /Geçersiz model/);
    assert.doesNotMatch(html, /99%/);
  }],

  ["STEP occurrences with duplicate names stay independently selectable", () => {
    const part = {positions: new Float32Array([0,0,0,1,0,0,0,1,0]), normals:null,
      indices:new Uint32Array([0,1,2]), label:"Kapak", group:"Kalıp"};
    const {nodes,scene} = buildAssembly([part,part]);
    assert.equal(nodes.length, 2);
    assert.notEqual(nodes[0].occurrenceId,nodes[1].occurrenceId);
    assert.deepEqual(nodes.map(n=>n.gltfNodes[0]),scene.children.map(m=>m.name));
    scene.children[0].visible = false;
    assert.equal(scene.children[1].visible,true);
  }],

  ["inspection section uses actual bounds and rejects clipped picks", () => {
    const bounds = { min:[10,-10,5] as const, max:[90,30,25] as const };
    const p = sectionPlane(bounds, {axis:"x",percent:25,reversed:false});
    assert.equal(p.at,30);
    assert.equal(visiblePoint([31,0,10],p),true);
    assert.equal(visiblePoint([29,0,10],p),false);
    const reversed = sectionPlane(bounds, {axis:"z",percent:50,reversed:true});
    assert.equal(reversed.at,15);
    assert.equal(visiblePoint([0,0,16],reversed),false);
    assert.equal(visiblePoint([0,0,14],reversed),true);
  }],
  ["inspection units never guess ambiguous mesh or converted preview", () => {
    assert.equal(defaultUnit("part.STEP",true),"mm");
    assert.equal(defaultUnit("part.glb",true),"m");
    assert.equal(defaultUnit("part.step",false),"native");
    assert.equal(defaultUnit("part.stl",true),"native");
    assert.equal(lengthLabel(0.04,"m"),"40 mm");
    assert.equal(lengthLabel(2,"inch"),"50,8 mm");
  }],
  ["inspection keeps hierarchy and measures just the selected transformed part", () => {
    const node = (id:string, name:string): ViewerNodeRecord => ({id,occurrenceId:id,partId:id,label:name,kind:"part",partCount:1,gltfNodes:[name],children:[]});
    const a = node("a","part-a"), b = node("b","part-b");
    const parent = {...node("parent","Assembly"),kind:"assembly",gltfNodes:[],children:[a,b]};
    const root = new Group();
    const nested = new Group();
    nested.name = "part-a";
    nested.position.set(10,20,30);
    const mesh = new Mesh(new BoxGeometry(40,20,10),new MeshStandardMaterial());
    mesh.scale.set(2,1,1);
    nested.add(mesh); root.add(nested);
    const other = new Mesh(new BoxGeometry(500,500,500),new MeshStandardMaterial());
    other.name = "part-b"; root.add(other);
    assert.deepEqual(partRows([parent]).map(r=>r.path[0].name),["Assembly","Assembly"]);
    assert.deepEqual(selectionMeshes(root,[parent],"a"),[mesh]);
    assert.deepEqual(selectionMeshes(root,[parent],"unknown"),[]);
    const bounds = measuredBounds([mesh])!;
    assert.deepEqual(bounds.min,[-30,10,25]);
    assert.deepEqual(bounds.max,[50,30,35]);
    const {bounds: measured,segments} = drawingGeometry([mesh]);
    assert.deepEqual(measured,bounds);
    assert.equal(segments.length,12);
    const svg = drawingSvg("<script>bad</script>",measured,segments,"mm");
    assert.match(svg,/X: 80 mm/);
    assert.match(svg,/Y: 20 mm/);
    assert.match(svg,/Z: 10 mm/);
    assert.match(svg,/ÖN · X\/Y/); assert.match(svg,/ÜST · X\/Z/); assert.match(svg,/SAĞ · Z\/Y/);
    assert.doesNotMatch(svg,/<script>/);
    other.name = "part-a";
    assert.deepEqual(selectionMeshes(root,[parent],"a"),[]);
    assert.throws(()=>drawingGeometry([]));
    mesh.geometry.dispose(); mesh.material.dispose(); other.geometry.dispose(); other.material.dispose();
  }],
  ["inspection smooth surfaces give projected contour edges", () => {
    const sphere = new Mesh(new SphereGeometry(10,32,24),new MeshStandardMaterial());
    const {bounds,segments,silhouettes} = drawingGeometry([sphere]);
    assert.ok(silhouettes.every(view=>view.length>0));
    assert.match(drawingSvg("Sphere",bounds,segments,"mm",silhouettes),/X: 20 mm/);
    sphere.geometry.dispose(); sphere.material.dispose();
  }],
  ["capture size preserves aspect, hardware and pixel caps", () => {
    assert.deepEqual(captureSize(1280,720,3840,8_400_000),{width:3840,height:2160});
    assert.deepEqual(captureSize(1280,720,3840,8_400_000,2048),{width:2048,height:1152});
    const portrait = captureSize(720,1280,1920,2_073_600,Infinity,true);
    assert.equal(portrait.width%2,0);assert.equal(portrait.height%2,0);
    assert.ok(portrait.width*portrait.height<=2_073_600);
    const fit = fitRect({width:900,height:1600},{width:1920,height:1080});
    assert.equal(fit.height,1080);assert.ok(fit.x>0);
    assert.throws(()=>captureSize(0,720,3840,8_400_000));
  }],
  ["capture chooses only supported silent container and safe filename",()=>{
    assert.equal(recordingMime(m=>m==="video/webm;codecs=vp8"),"video/webm;codecs=vp8");
    assert.equal(recordingMime(m=>m==="video/mp4"),"video/mp4");
    assert.equal(recordingMime(()=>false),"");
    assert.equal(recordingExtension("video/mp4;codecs=avc1"),"mp4");
    assert.equal(recordingExtension("video/webm;codecs=vp9"),"webm");
    assert.equal(safeCaptureName("../Parça: 1.stp"),"_Parça_1.stp");
    assert.equal(MAX_RECORD_SECONDS,120);
  }],
  ["supplier sheet requires explicit physical unit and labels source/limitations",()=>{
    assert.equal(canMakeSupplierSheet("native",true),false);
    assert.equal(canMakeSupplierSheet("mm",false),false);
    assert.equal(canMakeSupplierSheet("mm",true),true);
    assert.match(unitBasis("a.step",true,"mm"),/OCCT/);
    assert.match(unitBasis("a.glb",true,"m"),/1000 mm/);
    assert.match(unitBasis("a.stl",true,"cm"),/10 mm/);
    const b={min:[0,0,0] as const,max:[80,50,12] as const};
    const edges=[[[0,0,0],[80,50,12]] as const];
    const meta={sourceName:"<fixture>.step",occurrenceId:"component_1",confirmed:false,sourceBasis:unitBasis("fixture.step",true,"mm")};
    assert.throws(()=>drawingSvg("fixture",b,edges,"mm",[],meta));
    assert.throws(()=>drawingSvg("fixture",b,edges,"native",[],{...meta,confirmed:true}));
    const sheet=drawingSvg("fixture",b,edges,"mm",[],{...meta,confirmed:true});
    assert.match(sheet,/Parça ölçü paftası/);assert.match(sheet,/X: 80 mm/);assert.match(sheet,/Y: 50 mm/);assert.match(sheet,/Z: 12 mm/);
    assert.match(sheet,/&lt;fixture&gt;\.step/);assert.match(sheet,/component_1/);assert.match(sheet,/NTS/);assert.match(sheet,/imalat öncesi/);
    assert.equal(SHEET_PIXELS.width,3508);assert.equal(SHEET_PIXELS.height,2480);
    assert.ok(Math.abs(A4_LANDSCAPE_POINTS.width/A4_LANDSCAPE_POINTS.height-297/210)<0.001);
  }],
  ["CAD popups separate orientation presets from part actions", () => {
    const render = (views: boolean) => renderToStaticMarkup(<CadMenu
      popup={{x:10, y:20, views}} actions={[["Gizle", () => undefined]]}
      title="Plaka" close={() => undefined} showViews={() => undefined} orient={() => undefined} />);
    const directions = render(true);
    for (const name of ["Ön", "Arka", "Sol", "Sağ", "Üst", "Alt", "İzometrik"]) {
      assert.ok(directions.includes(">" + name + "<"));
    }
    assert.doesNotMatch(directions, /Gizle/);
    assert.match(render(false), /Gizle/);
  }],

  ["dashboard basic render", () => {
  const html = renderToStaticMarkup(
    <div>
      <UploadDropzone onUpload={async () => undefined} uploads={[]} />
      <AttentionPanel files={[mapFileRecord(rawFile)]} />
    </div>,
  );

  assert.match(html, /Upload intake/);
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
  }],

  ["upload sends the selected project and selects the accepted file", async () => {
    const original = globalThis.XMLHttpRequest;
    const file = new File(["fixture"], "example.stl");
    class RequestStub {
      upload = { addEventListener() {} };
      status = 200;
      response = { file_id: "accepted" };
      onload = () => {};
      open(method: string, url: string) {
        assert.equal(method, "POST");
        assert.match(url, /files\/upload$/);
      }
      send(data: FormData) {
        assert.equal(data.get("upload"), file);
        assert.equal(data.get("projectId"), "selected-project");
        this.onload();
      }
    }
    try {
      globalThis.XMLHttpRequest = RequestStub as unknown as typeof XMLHttpRequest;
      const receipt = await uploadFile(file, { projectId: "selected-project" });
      const html = renderToStaticMarkup(<ExplorerFilePane initialId={receipt.file_id} files={[{ fileId: "accepted", originalFilename: file.name, status: "queued", kind: "3d", mode: null, createdAt: null }]} onShare={() => undefined} />);
      assert.match(html, /aria-pressed="true"/);
      assert.match(html, /href="\/files\/accepted"/);
      assert.doesNotMatch(html, /accepted\/viewer/);
    } finally {
      globalThis.XMLHttpRequest = original;
    }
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
    assert.doesNotMatch(html, /href="[^"]*fixture-id|>3D modeli aç<|>Paylaş</);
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

checks.push(["shared chat carries five complete turns across model changes", () => {
  const turns = Array.from({length: 12}, (_,i) => ({
    role: i % 2 ? "assistant" as const : "user" as const,
    label: "internal route", content: String(i),
  }));
  const messages = contextFor(turns, "next");
  assert.equal(messages.length, 11);
  assert.deepEqual(messages[0], {role:"user",content:"2"});
  assert.deepEqual(messages.at(-1), {role:"user",content:"next"});
  turns[11].content = "x".repeat(32001);
  assert.equal(contextFor(turns,"next").length,1);
}]);

checks.push(["chat routes creation prompts and respects manual mode", () => {
  assert.equal(intent("Bir web sitesi oluştur"),"site");
  assert.equal(intent("Şirket logosu tasarla"),"draw");
  assert.equal(intent("Resim oluştur","chat"),"chat");
  assert.equal(intent("/dosya hatayı düzelt"),"file");
  assert.equal(intent("/ajan test"),"agent");
}]);
checks.push(["Codex uses Responses API with storage disabled",async()=>{
  const messages=[{role:"user" as const,content:"merhaba"}];
  const r=await connect({action:"chat",service:"openai",key:"fake-key-test",model:"gpt-5.3-codex",messages},async(url,opt)=>{
    assert.equal(String(url),"https://api.openai.com/v1/responses");
    const body=JSON.parse(String(opt.body));
    assert.equal(body.store,false);
    assert.deepEqual(body.input,messages);
    return Response.json({status:"completed",output:[{type:"message",content:[{type:"output_text",text:"ok"}]}]});
  });
  assert.equal(r.reply,"ok");
}]);

checks.push(["hidden account routing uses committed-state refresh helper", () => {
  const source = fs.readFileSync(path.join(frontendRoot, "components", "admin", "AccountRouting.tsx"), "utf8");
  assert.match(source, /return refreshOwnerAccounts\(\{/);
  assert.match(source, /state:\s*refreshState\.current/);
  assert.match(source, /read:\s*\(\)\s*=>\s*current\.current/);
  assert.match(source, /visible:\s*\(\)\s*=>\s*document\.visibilityState\s*===\s*"visible"/);
  assert.match(source, /current\.current = \{ client, busy, paused, active: true \}/);
  assert.match(source, /current\.current\.active = false/);
  assert.match(source, /onClick=\{\(\) => refreshAccounts\(true\)\}/);
  const vault = fs.readFileSync(path.join(frontendRoot, "components", "admin", "ConnectionVault.tsx"), "utf8");
  assert.match(vault, /const routingPaused = !aiMode && \(!accounts \|\| services\);/);
  assert.match(vault, /<div hidden=\{routingPaused\}>\s*<AccountRouting\s+paused=\{routingPaused\}/);
}]);
checks.push(["account refresh behavioral regressions", async () => {
  const { runAccountRefreshChecks } = require("../../scripts/test-account-refresh.cjs");
  await runAccountRefreshChecks();
}]);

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
