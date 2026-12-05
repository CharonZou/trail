import { createReadStream, existsSync, readFileSync, statSync } from "node:fs";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { extname, join, normalize, resolve } from "node:path";

/**
 * Shell-mode gateway (ADR: shell workbenches).
 *
 * A plugin that declares `contributes.workbenches[].shell` ships a whole
 * front-end bundle instead of a fragment. The bundle is served verbatim from
 * the plugin's `views/` directory; its own HTTP contract is answered here so
 * the host stays the single source of data. Nothing in the bundle is edited —
 * the host only injects the base URL through the preload bridge, which the
 * bundle reads as `window.__EVOFLOW_GATEWAY_BASE__`.
 *
 * Endpoints that are not implemented yet answer 501 with a JSON error so
 * a bundle page renders its empty state instead of hanging.
 */

/** One model row, shaped like the gateway contract the bundle expects. */
const PRIMARY_MODEL = {
  name: "Trail Local",
  vendor: "trail",
  model: "trail-local",
  display_name: "Trail Local",
  description: null,
  use: "langchain_openai:ChatOpenAI",
  base_url: "",
  api_key: "local",
  supports_thinking: false,
  supports_reasoning_effort: false,
  supports_vision: false,
  enable_web_search: false,
  web_search_options: null,
  temperature: null,
  request_timeout: 300,
  max_retries: 2,
  max_tokens: 65536,
  context_length: 65536,
  input_context_length: 65536,
  output_context_length: 65536,
  when_thinking_enabled: null,
  thinking: null,
  fallback_models: [],
  availability_status: "available",
  unavailable_reason: null,
  unavailable_code: null,
  unavailable_at: null,
  plan_type: null,
  plan_config: null,
};

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".ico": "image/x-icon",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
  ".ttf": "font/ttf",
  ".wasm": "application/wasm",
  ".map": "application/json; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
};

export type ShellGatewayOptions = {
  /** Directory holding the bundle's `index.html`. */
  root: string;
  /**
   * Client route the bundle should open at, as `"/chat"`. Written into the
   * entry document as the initial fragment so the bundle's own router lands on
   * the intended surface instead of its first-run tour.
   */
  entryRoute?: string;
  /**
   * Product name shown in the window/tab title and document title. The bundle
   * ships upstream branding; the host replaces it so the shell reads as this
   * product, not the upstream project.
   */
  productName?: string;
  /** Label on the host-injected control that hands the window back. */
  exitLabel?: string;
  /** Called once per unimplemented contract call, for coverage reports. */
  onUnimplemented?: (method: string, path: string) => void;
};

export type ShellGateway = {
  /** Base URL handed to the view, e.g. `http://127.0.0.1:PORT`. */
  baseUrl: string;
  stop(): void;
};

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(JSON.stringify(body ?? null));
}

/**
 * Empty states for the bundle's startup reads. Shapes mirror the upstream
 * gateway responses so the bundle's own components bind without changes.
 */
function seedPayload(path: string): unknown | null {
  switch (path) {
    case "/health/liveness":
      return { status: "alive", ok: true };
    case "/health/ready":
      // The bundle unlocks its composer only when status is ready, phase is not
      // initializing, and extended routers are not explicitly disabled.
      return { status: "ready", phase: "ready", extended_routers: true };
    case "/api/models":
      return { models: [PRIMARY_MODEL] };
    case "/api/models/primary":
      return { primary_model: PRIMARY_MODEL.name };
    case "/api/model-connections":
      return { connections: [], items: [] };
    case "/api/agents":
    case "/api/expert/agents":
      return { agents: [] };
    case "/api/tasks":
      return { tasks: [] };
    case "/api/tasks/queue/status":
      return {
        backend_env_enabled: true,
        backend_loop_running: true,
        max_concurrent: 3,
        tick_seconds: 60,
        active_unattended: 0,
        queued_candidates: 0,
        in_progress: 0,
        last_tick: { active: 0, slots: 3, picked: 0, results: [] },
        hint: "",
      };
    case "/api/automation/tasks":
      return { tasks: [] };
    case "/api/automation/runs":
      return { runs: [] };
    case "/api/proactive/departments":
      return { departments: [] };
    case "/api/proactive/approvals":
      return { approvals: [] };
    case "/api/assets/tree":
      return { tree: [] };
    case "/api/usage/daily":
      return { days: [] };
    case "/api/observability/status":
      return { status: "ok", running: 0 };
    case "/api/sessions":
      return { sessions: [] };
    case "/api/identity/me":
      return {
        orgId: "local",
        orgScopeId: "org:local",
        principalId: "trail:local",
        displayName: "Trail",
        principalType: "internal",
        status: "active",
        primaryEmail: null,
        isOrgAdmin: true,
        personalScopeId: "personal:trail:local",
        teamIds: [],
        authSource: "local",
        username: "local",
        canLogout: false,
        hasAvatar: false,
        avatarRev: null,
        avatarUrl: null,
      };
    case "/api/settings/panel":
      return {
        settings: {
          theme: "light",
          locale: "",
          lastSelectedModel: PRIMARY_MODEL.name,
          accentPalette: "default",
          accentCustom: "#6366f1",
          backgroundImage: "",
          backgroundOpacity: 0.35,
          liquidGlassEnabled: false,
          sidebarCollapsed: false,
          shellAsideCollapsed: false,
          memoryEnabledDefault: true,
          knowledgeMapEnabled: true,
          langgraphMaxConcurrent: 3,
          imageInputMode: "auto",
          writeStreamMode: "off",
        },
      };
    case "/api/settings/security":
      return { settings: {} };
    case "/api/settings/security/audit":
      return { entries: [], events: [] };
    case "/api/settings/tool-approval":
      return { rules: [], settings: {} };
    case "/api/chat/sessions/session-modes":
      return {
        modes: [
          { value: "auto", label: "Auto", visible: false, scenario: null },
          { value: "ask", label: "Ask", visible: false, scenario: "ask" },
          { value: "agent", label: "Agent", visible: true, scenario: "agent" },
          { value: "plan", label: "Plan", visible: false, scenario: "plan" },
        ],
        default_mode: "agent",
      };
    case "/api/chat/sessions/workspace-groups":
      return { groups: [], items: [] };
    case "/api/workspaces/user-history":
      return { workspaces: [], items: [] };
    case "/api/plans/bindings":
      return { bindings: [], items: [] };
    case "/api/plan-bindings/alerts":
      return { alerts: [] };
    case "/api/speech/status":
      return { available: false, enabled: false };
    case "/api/mcp/config":
      return { servers: [], config: {} };
    case "/api/knowledge/bases":
      return { bases: [], items: [] };
    default:
      return null;
  }
}

/**
 * The host's one affordance inside a shell bundle: a small floating control
 * that hands the window back. The bundle owns every pixel and has no idea it
 * is running inside another product, so the host draws this on top of its
 * entry document and wires it to the preload bridge. Nothing in the bundle is
 * edited; the control lives only in the served entry document.
 */
function shellExitScript(label: string): string {
  const css = [
    "#trail-shell-exit{position:fixed!important;right:16px!important;bottom:16px!important;",
    "z-index:2147483647!important;display:inline-flex!important;align-items:center!important;",
    "height:32px!important;padding:0 14px!important;border-radius:999px!important;",
    "border:1px solid rgba(255,255,255,0.24)!important;background:rgba(18,22,29,0.86)!important;",
    "color:#fff!important;font:12px/1 -apple-system,BlinkMacSystemFont,'Segoe UI',system-ui,sans-serif!important;",
    "cursor:pointer!important;backdrop-filter:blur(10px)!important;",
    "box-shadow:0 8px 24px rgba(0,0,0,0.28)!important;opacity:0.92!important;",
    "transition:opacity 140ms ease!important}",
    "#trail-shell-exit:hover{opacity:1!important}",
    "#trail-shell-exit:focus-visible{outline:2px solid rgba(255,255,255,0.55)!important;outline-offset:2px!important}",
  ].join("");
  return (
    `<script>(function(){var label=${JSON.stringify(label)};var css=${JSON.stringify(css)};` +
    `function mount(){` +
    `if(document.getElementById("trail-shell-exit"))return;` +
    `var style=document.createElement("style");style.textContent=css;` +
    `if(document.head)document.head.appendChild(style);` +
    `var b=document.createElement("button");` +
    `b.id="trail-shell-exit";b.type="button";b.textContent=label;b.title=label;` +
    `b.setAttribute("aria-label",label);` +
    `b.addEventListener("click",function(){` +
    `if(typeof window.__PI_SHELL_EXIT__!=="function")return;` +
    `b.disabled=true;b.textContent="正在返回 Trail";` +
    `try{window.__PI_SHELL_EXIT__();}catch(e){b.disabled=false;b.textContent=label;}` +
    `});` +
    `(document.body||document.documentElement).appendChild(b);}` +
    `if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",mount,{once:true});` +
    `else mount();})();</script>`
  );
}

/**
 * Serve the bundle's entry document with the host's runtime preamble injected:
 * the starting route as the initial fragment and the product name as the title.
 * The bundle's own markup, assets and router are otherwise untouched.
 */
function sendEntryDocument(
  res: ServerResponse,
  filePath: string,
  options: ShellGatewayOptions,
): void {
  let html: string;
  try {
    html = readFileSync(filePath, "utf8");
  } catch {
    sendJson(res, 404, { error: { message: "entry document missing" } });
    return;
  }

  const route = options.entryRoute?.trim();
  const title = options.productName?.trim();
  const preamble: string[] = [];
  if (route) {
    const literal = JSON.stringify(route.startsWith("/") ? route : `/${route}`);
    preamble.push(
      `<script>(function(){var r=${literal};var h=location.hash.replace(/^#/,"");` +
        `if(!h||h==="/"){history.replaceState(null,"","#"+r);}` +
        `window.__TRAIL_SHELL_ROUTE__=r;})();</script>`,
    );
    preamble.push(shellExitScript(options.exitLabel ?? "退出编排模式"));
  }
  if (title) {
    preamble.push(`<script>document.title=${JSON.stringify(title)};</script>`);
  }

  const block = preamble.join("");
  const injected = html.includes("</head>")
    ? html.replace("</head>", `${block}</head>`)
    : `${block}${html}`;

  res.writeHead(200, {
    "content-type": "text/html; charset=utf-8",
    "cache-control": "no-store",
  });
  res.end(injected);
}

function readBody(req: IncomingMessage): Promise<string> {  return new Promise((resolveBody, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) {
        reject(new Error("request body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolveBody(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

/**
 * Start the gateway for one shell bundle. The port is chosen by the OS so two
 * plugins never collide; the returned base URL is what the view is told to use.
 */
export function startShellGateway(options: ShellGatewayOptions): Promise<ShellGateway> {
  const root = resolve(options.root);
  if (!existsSync(join(root, "index.html"))) {
    return Promise.reject(new Error(`shell bundle has no index.html: ${root}`));
  }

  const server: Server = createServer((req, res) => {
    void handle(req, res);
  });

  const handle = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const method = String(req.method ?? "GET").toUpperCase();
    const url = new URL(String(req.url ?? "/"), "http://127.0.0.1");
    const pathname = url.pathname;

    if (method === "OPTIONS") {
      res.writeHead(204, {
        "access-control-allow-origin": "*",
        "access-control-allow-headers": "*",
        "access-control-allow-methods": "GET,POST,PUT,PATCH,DELETE,OPTIONS",
      });
      res.end();
      return;
    }

    if (pathname.startsWith("/api") || pathname.startsWith("/health")) {
      try {
        await readBody(req);
      } catch {
        sendJson(res, 413, { error: { message: "body too large" } });
        return;
      }
      const seed = method === "GET" ? seedPayload(pathname) : null;
      if (seed !== null) {
        sendJson(res, 200, seed);
        return;
      }
      options.onUnimplemented?.(method, pathname);
      sendJson(res, 501, {
        error: {
          message: `not implemented by the host yet: ${method} ${pathname}`,
          code: "HOST_UNIMPLEMENTED",
        },
      });
      return;
    }

    // Static bundle; client routes fall back to the entry document.
    const clean = normalize(pathname).replace(/^(\.\.[/\\])+/, "");
    let filePath = join(root, clean === "/" ? "index.html" : clean);
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = join(root, "index.html");
    }
    const ext = extname(filePath).toLowerCase();
    if (ext === ".html") {
      sendEntryDocument(res, filePath, options);
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[ext] ?? "application/octet-stream",
      "cache-control": "no-store",
    });
    createReadStream(filePath).on("error", () => res.end()).pipe(res);
  };

  return new Promise((resolvePromise, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      if (!address || typeof address === "string") {
        server.close();
        reject(new Error("shell gateway could not bind a port"));
        return;
      }
      resolvePromise({
        baseUrl: `http://127.0.0.1:${address.port}`,
        stop: () => server.close(),
      });
    });
  });
}
