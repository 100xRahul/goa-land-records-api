import {
  buildPostBody,
  mergeSetCookie,
  parseAspNetForm,
  parseSelectOptions,
  type SelectOption,
} from "../aspnet";
import type { FieldName, OptionsResult } from "./options-types";
import {
  GOA_ONLINE_FORM_URL,
  GOA_ONLINE_REV31_URL,
} from "./goa-online-property-register";

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const F = {
  taluka: "ctl00$Main$drpTaluka",
  village: "ctl00$Main$drpVillage",
  survey: "ctl00$Main$drpSurveyNo",
  subdiv: "ctl00$Main$drpSubdivNo",
};

const FIELD_ORDER: FieldName[] = ["taluka", "village", "survey", "subdiv"];

const SELECT_BY_FIELD: Record<FieldName, string> = {
  district: "",
  taluka: F.taluka,
  village: F.village,
  survey: F.survey,
  subdiv: F.subdiv,
};

const EVENT_BY_FIELD: Record<FieldName, string> = {
  district: "",
  taluka: F.taluka,
  village: F.village,
  survey: F.survey,
  subdiv: F.subdiv,
};

interface SessionState {
  cookie: string;
  form: Record<string, string>;
  html: string;
}

async function siteGet(cookie: string, url: string): Promise<SessionState> {
  const headers = new Headers({ "User-Agent": USER_AGENT });
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(url, { method: "GET", headers });
  const html = await response.text();
  if (!response.ok) {
    throw new Error(`Goa Online GET failed (${response.status})`);
  }
  if (/logged out/i.test(html)) {
    throw new Error(
      "Goa Online returned logout page. Enter via DeptServices REV31 first."
    );
  }
  return {
    cookie: mergeSetCookie(cookie, response.headers.get("set-cookie")),
    form: parseAspNetForm(html),
    html,
  };
}

async function sitePost(
  cookie: string,
  url: string,
  body: string,
  referer: string
): Promise<SessionState> {
  const headers = new Headers({
    "User-Agent": USER_AGENT,
    "Content-Type": "application/x-www-form-urlencoded",
    Referer: referer,
    Origin: "https://goaonline.gov.in",
  });
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(url, { method: "POST", headers, body });
  const html = await response.text();
  if (!response.ok) {
    throw new Error(`Goa Online POST failed (${response.status})`);
  }
  return {
    cookie: mergeSetCookie(cookie, response.headers.get("set-cookie")),
    form: parseAspNetForm(html),
    html,
  };
}

async function enterPropertyRegister(): Promise<SessionState> {
  const entry = await siteGet("", GOA_ONLINE_REV31_URL);
  const proceedBody = buildPostBody(entry.form, {}, "ctl00$cphBody$gvService$ctl02$lnkProceedApply");
  const form = await sitePost(
    entry.cookie,
    GOA_ONLINE_REV31_URL,
    proceedBody,
    GOA_ONLINE_REV31_URL
  );
  if (!/taluka/i.test(form.html)) {
    throw new Error(
      "Could not open Property Register form. Goa Online may be down or blocking the request."
    );
  }
  return form;
}

function valuesFromParent(parent: Record<string, string>): Record<string, string> {
  return {
    [F.taluka]: parent.taluka ?? "",
    [F.village]: parent.village ?? "",
    [F.survey]: parent.survey ?? "",
    [F.subdiv]: parent.subdiv ?? "",
  };
}

async function cascadeToField(
  parent: Record<string, string>,
  targetField: FieldName
): Promise<SessionState> {
  let state = await enterPropertyRegister();
  const targetIndex = FIELD_ORDER.indexOf(targetField);
  if (targetIndex < 0) {
    throw new Error(`Invalid field "${targetField}" for goa-online-property-register`);
  }

  for (let i = 0; i < targetIndex; i += 1) {
    const field = FIELD_ORDER[i];
    const value = parent[field];
    if (!value) {
      throw new Error(`Missing parent.${field} required before loading ${targetField} values`);
    }
    const updates = valuesFromParent(parent);
    const body = buildPostBody(state.form, updates, EVENT_BY_FIELD[field]);
    state = await sitePost(
      state.cookie,
      GOA_ONLINE_FORM_URL,
      body,
      GOA_ONLINE_FORM_URL
    );
  }

  return state;
}

function nextField(field: FieldName): FieldName | null {
  const index = FIELD_ORDER.indexOf(field);
  return index >= 0 && index < FIELD_ORDER.length - 1
    ? FIELD_ORDER[index + 1]
    : null;
}

function buildHint(field: FieldName): string {
  const nf = nextField(field);
  if (!nf) {
    return "All values collected. Call fetch_goa_online_property_register with the selected codes.";
  }
  return `Pick one value, then request dropdown values for "${nf}" with parent updated.`;
}

export async function getGoaOnlineOptions(
  field: FieldName,
  parent: Record<string, string> = {}
): Promise<OptionsResult> {
  if (!FIELD_ORDER.includes(field)) {
    throw new Error(
      `Invalid field "${field}" for goa-online-property-register. Use: ${FIELD_ORDER.join(", ")}`
    );
  }

  const state =
    field === "taluka"
      ? await enterPropertyRegister()
      : await cascadeToField(parent, field);

  const options = parseSelectOptions(state.html, SELECT_BY_FIELD[field]);

  return {
    source: "goa-online-property-register",
    field,
    nextField: nextField(field),
    parent,
    options,
    hint: buildHint(field),
  };
}

export const GOA_ONLINE_FIELDS: FieldName[] = FIELD_ORDER;
