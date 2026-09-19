import type { FormFields } from "../form"

export type AjaxDelta = {
  panels: FormFields
  hiddenFields: FormFields
}

export type AjaxMergedPage = {
  form: FormFields
  html: string
}

/** Parse Microsoft ASP.NET AJAX UpdatePanel delta responses. */
export function parseAjaxDelta(delta: string): AjaxDelta {
  const panels: FormFields = {};
  const hiddenFields: FormFields = {};

  if (!delta.startsWith("1|#||")) {
    return { panels, hiddenFields };
  }

  let pos = 5;
  const countEnd = delta.indexOf("|", pos);

  if (countEnd < 0) return { panels, hiddenFields };

  const blockCount = Number.parseInt(delta.slice(pos, countEnd), 10);
  pos = countEnd + 1;

  for (let i = 0; i < blockCount; i += 1) {
    const parsed = readDeltaBlock(delta, pos);

    if (!parsed) break;
    pos = parsed.nextPos;

    if (parsed.type === "updatePanel") {
      panels[parsed.id] = parsed.content;
    } else if (parsed.type === "hiddenField") {
      hiddenFields[parsed.id] = parsed.content;
    }
  }

  while (pos < delta.length) {
    const parsed = readDeltaBlock(delta, pos);

    if (!parsed) break;
    pos = parsed.nextPos;

    if (parsed.type === "hiddenField") {
      hiddenFields[parsed.id] = parsed.content;
    } else {
      break;
    }
  }

  return { panels, hiddenFields };
}

function readDeltaBlock(
  delta: string,
  pos: number
): {
  type: string;
  id: string;
  content: string;
  nextPos: number;
} | null {
  const lenEnd = delta.indexOf("|", pos);

  if (lenEnd < 0) return null;

  const length = Number.parseInt(delta.slice(pos, lenEnd), 10);

  if (Number.isNaN(length)) return null;

  pos = lenEnd + 1;
  const typeEnd = delta.indexOf("|", pos);

  if (typeEnd < 0) return null;
  const type = delta.slice(pos, typeEnd);

  pos = typeEnd + 1;
  const idEnd = delta.indexOf("|", pos);

  if (idEnd < 0) return null;
  const id = delta.slice(pos, idEnd);

  pos = idEnd + 1;
  const content = delta.slice(pos, pos + length);
  pos += length;

  if (pos < delta.length && delta[pos] === "|") {
    pos += 1;
  }

  return { type, id, content, nextPos: pos };
}

export function applyAjaxDelta(
  form: FormFields,
  html: string,
  delta: AjaxDelta
): AjaxMergedPage {
  const nextForm = { ...form, ...delta.hiddenFields };
  let nextHtml = html;

  for (const [panelId, content] of Object.entries(delta.panels)) {
    nextHtml = replacePanelHtml(nextHtml, panelId, content);
  }

  return { form: nextForm, html: nextHtml };
}

function replacePanelHtml(
  html: string,
  panelId: string,
  content: string
): string {
  const marker = `id="${panelId}"`;
  const start = html.indexOf(marker);

  if (start < 0) {
    return `${html}\n<div id="${panelId}">${content}</div>`;
  }

  const openEnd = html.indexOf(">", start);

  if (openEnd < 0) return html;

  let depth = 1;
  let pos = openEnd + 1;
  const tagRe = /<(\/?)div\b/gi;
  tagRe.lastIndex = pos;

  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(html)) !== null) {
    if (match[1] === "/") depth -= 1;
    else depth += 1;

    if (depth === 0) {
      return html.slice(0, openEnd + 1) + content + html.slice(match.index);
    }
  }

  return html;
}

export function isAjaxDelta(text: string): boolean {
  return text.startsWith("1|#||");
}
