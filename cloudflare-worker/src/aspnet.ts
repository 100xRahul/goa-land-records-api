import { type FormFields } from "./form"

const INPUT_RE = /<input\b([^>]*)\/?>/gi;

const SELECT_RE = /<select\b([^>]*)>([\s\S]*?)<\/select>/gi;

const OPTION_SELECTED_RE =
  /<option\b[^>]*\bselected\b[^>]*\bvalue="([^"]*)"[^>]*>/i;

const OPTION_FIRST_RE = /<option\b[^>]*\bvalue="([^"]*)"[^>]*>/i;

const NAME_RE = /\bname="([^"]+)"/i;

const VALUE_RE = /\bvalue="([^"]*)"/i;

const TYPE_RE = /\btype="([^"]+)"/i;

function attr(tag: string, re: RegExp): string {
  const m = tag.match(re);

  return m ? m[1] : "";
}

export function parseAspNetForm(html: string) {
  const data: FormFields = {}

  let match: RegExpExecArray | null;
  INPUT_RE.lastIndex = 0;

  while ((match = INPUT_RE.exec(html)) !== null) {
    const tag = match[1];
    const name = attr(tag, NAME_RE);

    if (!name) continue;

    const type = attr(tag, TYPE_RE).toLowerCase();
    const value = attr(tag, VALUE_RE);
    const checked = /\bchecked\b/i.test(tag);

    if (type === "radio") {
      if (checked) data[name] = value || "on";
      continue;
    }

    if (type === "checkbox") {
      if (checked) data[name] = value || "on";
      continue;
    }

    if (type === "submit" || type === "button" || type === "image") {
      continue;
    }

    data[name] = value;
  }

  SELECT_RE.lastIndex = 0;

  while ((match = SELECT_RE.exec(html)) !== null) {
    const name = attr(match[1], NAME_RE);

    if (!name) continue;

    const inner = match[2];
    const selected = inner.match(OPTION_SELECTED_RE);
    const first = inner.match(OPTION_FIRST_RE);
    data[name] = selected?.[1] ?? first?.[1] ?? "";
  }

  return data;
}

export function mergeSetCookie(existing: string, setCookie: string | null): string {
  const jar = new Map<string, string>();

  for (const part of existing.split(";").map((s) => s.trim()).filter(Boolean)) {
    const [k, ...rest] = part.split("=");

    if (k) jar.set(k, rest.join("="));
  }

  if (setCookie) {
    const first = setCookie.split(";")[0];
    const [k, ...rest] = first.split("=");

    if (k) jar.set(k.trim(), rest.join("="));
  }

  return Array.from(jar.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

const GOA_ONLINE_SELECT_FIELDS = new Set([
  "ctl00$Main$drpTaluka",
  "ctl00$Main$drpVillage",
  "ctl00$Main$drpSurveyNo",
  "ctl00$Main$drpSubdivNo",
]);

export function buildAsyncPostBody(
  form: FormFields,
  updates: FormFields,
  eventTarget: string,
  updatePanel = "ctl00$Main$upddrp"
): string {
  const body = new URLSearchParams();
  const updateKeys = new Set(Object.keys(updates));

  for (const [key, value] of Object.entries(form)) {
    if (key === "__EVENTTARGET" || key === "__EVENTARGUMENT") continue;

    if (key.startsWith("ctl00$ContentPlaceHolder1$btn")) continue;

    if (GOA_ONLINE_SELECT_FIELDS.has(key) && !updateKeys.has(key)) continue;
    body.set(key, value);
  }

  for (const [key, value] of Object.entries(updates)) {
    body.set(key, value);
  }

  body.set("ctl00$ToolkitScriptManager", `${updatePanel}|${eventTarget}`);
  body.set("__EVENTTARGET", eventTarget);
  body.set("__EVENTARGUMENT", "");
  body.set("__ASYNCPOST", "true");

  return body.toString();
}

export function buildPostBody(
  form: FormFields,
  updates: FormFields,
  eventTarget = "",
  submitButton?: { name: string; value: string }
): string {
  const body = new URLSearchParams();

  for (const [key, value] of Object.entries(form)) {
    if (key === "__EVENTTARGET" || key === "__EVENTARGUMENT") continue;

    if (key.startsWith("ctl00$ContentPlaceHolder1$btn")) continue;
    body.set(key, value);
  }

  for (const [key, value] of Object.entries(updates)) {
    body.set(key, value);
  }

  body.set("__EVENTTARGET", eventTarget);
  body.set("__EVENTARGUMENT", "");

  if (submitButton) {
    body.set(submitButton.name, submitButton.value);
  }

  return body.toString();
}

export function extractErrorMessage(html: string): string {
  const match = html.match(
    /id="ContentPlaceHolder1_lblmessage"[^>]*>([^<]*)</i
  );

  return match?.[1]?.trim() ?? "";
}

const OPTION_RE =
  /<option\b([^>]*)\bvalue="([^"]*)"[^>]*>([\s\S]*?)<\/option>/gi;

export interface SelectOption {
  value: string;
  label: string;
}

export function parseSelectOptions(
  html: string,
  selectName: string
): SelectOption[] {
  const selectMatch = html.match(
    new RegExp(
      `<select\\b[^>]*name="${selectName.replace(/\$/g, "\\$")}"[^>]*>([\\s\\S]*?)<\\/select>`,
      "i"
    )
  );

  if (!selectMatch) return [];

  const inner = selectMatch[1];
  const options: SelectOption[] = [];
  let match: RegExpExecArray | null;
  OPTION_RE.lastIndex = 0;

  while ((match = OPTION_RE.exec(inner)) !== null) {
    const value = match[2].trim();
    const label = match[3].replace(/\s+/g, " ").trim();

    if (!value || value === "0" || value === "NA" || value === "--- Select ---") {
      if (/select/i.test(label)) continue;
    }

    if (!value || value === "0" || value === "NA") continue;

    if (/^--+\s*select/i.test(label)) continue;
    options.push({ value, label });
  }

  return options;
}
