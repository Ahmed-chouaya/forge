import { readFileSync, existsSync } from "node:fs";
import { join, relative, matchesGlob } from "node:path";

const root = process.cwd();
const rules = existsSync(join(root, "forge.json")) ? JSON.parse(readFileSync(join(root, "forge.json"), "utf8")).rules ?? {} : {};
const ds = rules.designSystem;

const RAW_CLASS = [
  [/text-\[\d+(\.\d+)?px\]/, "a hand-set text size"],
  [/#[0-9a-fA-F]{3,8}\b/, "a hand-picked colour"],
  [/\brgba?\(/, "a hand-picked colour"],
];

const designSystem = {
  meta: {
    messages: {
      raw: "Build screens from the design system ({{parts}}): {{what}} found. Use a design-system part or token. If no part fits, do not build a one-off: ask the owner for a new part with a mockup, and say so in your summary.",
    },
  },
  create(context) {
    if (!ds) return {};
    const file = relative(root, context.filename);
    if ((ds.parts ? [ds.parts].flat() : []).some((g) => matchesGlob(file, g))) return {};
    const parts = [ds.parts].flat().join(", ");
    const raw = new Set(ds.rawElements ?? []);
    const banned = ds.bannedImports ?? [];
    const report = (node, what) => context.report({ node, messageId: "raw", data: { parts, what } });
    return {
      JSXOpeningElement(node) {
        if (node.name.type === "JSXIdentifier" && raw.has(node.name.name)) report(node, `a raw <${node.name.name}>`);
      },
      JSXAttribute(node) {
        if (node.name.type !== "JSXIdentifier" || node.name.name !== "className" || !node.value) return;
        const text = context.sourceCode.getText(node.value);
        const hit = RAW_CLASS.find(([re]) => re.test(text));
        if (hit) report(node, hit[1]);
      },
      ImportDeclaration(node) {
        const src = String(node.source.value);
        const bad = banned.find((b) => src === b || src.endsWith(`/${b}`));
        if (bad) report(node, `an import of ${bad}`);
      },
    };
  },
};

export default { "design-system": designSystem };
