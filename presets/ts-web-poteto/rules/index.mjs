import { readFileSync, existsSync } from "node:fs";
import { join, relative, dirname, normalize, matchesGlob } from "node:path";
import { pathToFileURL } from "node:url";

const root = process.cwd();
const config = existsSync(join(root, "forge.json")) ? JSON.parse(readFileSync(join(root, "forge.json"), "utf8")).rules ?? {} : {};

const rel = (context) => relative(root, context.filename);
const allowed = (context, globs = []) => globs.some((g) => matchesGlob(rel(context), g));

function isClientFile(program) {
  const first = program.body[0];
  return first?.type === "ExpressionStatement" && (first.directive === "use client" || first.expression?.value === "use client");
}

function calleeName(node) {
  const c = node.callee;
  if (c.type === "Identifier") return c.name;
  if (c.type === "MemberExpression" && !c.computed && c.property.type === "Identifier" && c.object.type === "Identifier") {
    return ["React", "window", "globalThis", "self"].includes(c.object.name) ? c.property.name : null;
  }
  return null;
}

function allowedHint(globs = []) {
  return globs.length
    ? `put a small, unit-tested shared hook in ${globs.join(" or ")} (allowed there) and use it here.`
    : "no folder allows it yet (forge.json rules); say so in your summary so the owner can allow a shared hooks folder, and do not work around this rule.";
}

const BUILTIN_ALLOW = [/^\s*(eslint|oxlint)-/, /^\s*@ts-expect-error/, /^\/\s*<reference /];

const noComments = {
  meta: {
    messages: {
      comment:
        "Comments are not allowed: they go stale and become excuses. Make the code say it (names, types, smaller functions). If it states a rule, make it a lint rule or a type. If it explains a workaround, fix the root cause instead.",
    },
  },
  create(context) {
    const extra = (config.commentsAllowed ?? []).map((p) => new RegExp(p));
    return {
      Program() {
        for (const comment of context.sourceCode.getAllComments()) {
          if ([...BUILTIN_ALLOW, ...extra].some((re) => re.test(comment.value))) continue;
          context.report({ loc: comment.loc, messageId: "comment" });
        }
      },
    };
  },
};

const EFFECTS = new Set(["useEffect", "useLayoutEffect"]);
const noUseEffect = {
  meta: {
    messages: {
      effect:
        "{{name}} is banned in product code. Derive values during render, handle the work in the event handler that causes it, or fetch on the server. If you truly need to sync with an external system (debouncing, subscriptions, the DOM), {{where}}",
    },
  },
  create(context) {
    if (allowed(context, config.effectsAllowed)) return {};
    return {
      CallExpression(node) {
        const name = calleeName(node);
        if (name && EFFECTS.has(name)) context.report({ node, messageId: "effect", data: { name, where: allowedHint(config.effectsAllowed) } });
      },
    };
  },
};

const TIMERS = new Set(["setTimeout", "setInterval", "requestAnimationFrame", "requestIdleCallback"]);
const noRawTimers = {
  meta: {
    messages: {
      timer:
        "{{name}} in a client component usually patches over an ordering or data-flow bug and causes jank. Fix the cause: make the state flow declarative, or await the real event. For real timing needs (debounce, polling), {{where}}",
    },
  },
  create(context) {
    if (allowed(context, config.timersAllowed)) return {};
    let client = false;
    return {
      Program(node) {
        client = isClientFile(node);
      },
      CallExpression(node) {
        const name = calleeName(node);
        if (client && name && TIMERS.has(name)) context.report({ node, messageId: "timer", data: { name, where: allowedHint(config.timersAllowed) } });
      },
    };
  },
};

function resolveSpecifier(context, spec) {
  for (const [alias, target] of Object.entries(config.aliases ?? {})) {
    if (spec.startsWith(alias)) return normalize(target + spec.slice(alias.length));
  }
  if (spec.startsWith(".")) return normalize(join(dirname(rel(context)), spec));
  return null;
}

const clientServerBoundary = {
  meta: {
    messages: {
      boundary:
        "A client component imports server-only code ({{spec}}). That ships server code to the browser or breaks the build. Move the work into a server component, server action or API route and pass plain data down.",
    },
  },
  create(context) {
    const serverOnly = config.serverOnly ?? [];
    if (!serverOnly.length) return {};
    let client = false;
    const checkSource = (source) => {
      if (!client || source?.type !== "Literal" || typeof source.value !== "string") return;
      const target = resolveSpecifier(context, source.value);
      if (target && serverOnly.some((g) => matchesGlob(target, g) || matchesGlob(`${target}/index`, g))) {
        context.report({ node: source, messageId: "boundary", data: { spec: source.value } });
      }
    };
    return {
      Program(node) {
        client = isClientFile(node);
      },
      ImportDeclaration(node) {
        if (node.importKind !== "type") checkSource(node.source);
      },
      ExportNamedDeclaration(node) {
        if (node.exportKind !== "type") checkSource(node.source);
      },
      ExportAllDeclaration(node) {
        checkSource(node.source);
      },
      ImportExpression(node) {
        checkSource(node.source);
      },
    };
  },
};

const localFile = new URL("./local.mjs", import.meta.url);
const local = existsSync(localFile) ? (await import(pathToFileURL(localFile.pathname).href)).default : {};

export default {
  meta: { name: "forge" },
  rules: {
    ...local,
    "no-comments": noComments,
    "no-use-effect": noUseEffect,
    "no-raw-timers": noRawTimers,
    "client-server-boundary": clientServerBoundary,
  },
};
