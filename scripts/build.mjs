// Builds dist/index.html: one self-contained page (inline CSS + JS, React from cdnjs).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import postcss from "postcss";
import tailwind from "@tailwindcss/postcss";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const src = (f) => path.join(root, "src", f);

const tsx = fs.readFileSync(src("ResumeCoach.tsx"), "utf8");
const js = ts
  .transpileModule(tsx, {
    compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2019, module: ts.ModuleKind.None },
  })
  .outputText.replace(/^"use strict";\s*/m, "");

const cssIn = fs.readFileSync(src("tailwind.css"), "utf8");
const { css } = await postcss([tailwind({ base: path.join(root, "src") })]).process(cssIn, { from: src("tailwind.css") });

const html = fs
  .readFileSync(src("template.html"), "utf8")
  .replace("/*__CSS__*/", () => css)
  .replace("/*__APP__*/", () => js.replace(/<\/script/gi, "<\\/script"));

// Everything before <main> (title, fonts, styles, scripts) belongs in <head>.
const cut = html.indexOf("<main");
const head = html.slice(0, cut);
const body = html.slice(cut);

const doc = `<!doctype html>
<html lang="ko">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="robots" content="noindex">
<meta name="description" content="질문에 하나씩 답하면 내 말투가 살아 있는 이력서 초안과 AI 다듬기 부탁 문장을 만들어 주는 직업훈련용 도우미.">
${head}
</head>
<body>
${body}
</body>
</html>
`;
fs.mkdirSync(path.join(root, "dist"), { recursive: true });
fs.writeFileSync(path.join(root, "dist", "index.html"), doc);
console.log(`dist/index.html — ${(doc.length / 1024).toFixed(0)} KB`);
