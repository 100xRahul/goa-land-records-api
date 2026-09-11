import {
  buildPostBody,
  mergeSetCookie,
  parseAspNetForm,
  parseSelectOptions,
  type SelectOption,
} from "../aspnet";
import type { FieldName, OptionsResult } from "./options-types";

const BASE_URL = "https://dslr.goa.gov.in/f114new.aspx";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const F = {
  district: "ctl00$ContentPlaceHolder1$ddlDistrict",
  taluka: "ctl00$ContentPlaceHolder1$DDtaluka",
  village: "ctl00$ContentPlaceHolder1$DDVillage",
  survey: "ctl00$ContentPlaceHolder1$DDSurvey",
  subdiv: "ctl00$ContentPlaceHolder1$DDSubdiv",
  ruralUrban: "ctl00$ContentPlaceHolder1$grpRuralUrban",
};

const FIELD_ORDER: FieldName[] = [
  "district",
  "taluka",
  "village",
  "survey",
  "subdiv",
];

const SELECT_BY_FIELD: Record<FieldName, string> = {
  district: F.district,
  taluka: F.taluka,
  village: F.village,
  survey: F.survey,
  subdiv: F.subdiv,
};

const EVENT_BY_FIELD: Record<FieldName, string> = {
  district: F.district,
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

async function siteGet(cookie: string): Promise<SessionState> {
  const headers = new Headers({ "User-Agent": USER_AGENT });
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(BASE_URL, { method: "GET", headers });
  const html = await response.text();
  if (!response.ok) throw new Error(`DSLR GET failed (${response.status})`);
  return {
    cookie: mergeSetCookie(cookie, response.headers.get("set-cookie")),
    form: parseAspNetForm(html),
    html,
  };
}

async function sitePost(
  cookie: string,
  body: string
): Promise<SessionState> {
  const headers = new Headers({
    "User-Agent": USER_AGENT,
    "Content-Type": "application/x-www-form-urlencoded",
  });
  if (cookie) headers.set("Cookie", cookie);
  const response = await fetch(BASE_URL, { method: "POST", headers, body });
  const html = await response.text();
  if (!response.ok) throw new Error(`DSLR POST failed (${response.status})`);
  return {
    cookie: mergeSetCookie(cookie, response.headers.get("set-cookie")),
    form: parseAspNetForm(html),
    html,
  };
}

function valuesFromParent(parent: Record<string, string>): Record<string, string> {
  return {
    [F.district]: parent.district ?? "",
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
  let state = await siteGet("");
  if (!state.form[F.ruralUrban]) state.form[F.ruralUrban] = "rbtnRural";

  const targetIndex = FIELD_ORDER.indexOf(targetField);
  if (targetIndex < 0) throw new Error(`Unknown field: ${targetField}`);

  for (let i = 0; i < targetIndex; i += 1) {
    const field = FIELD_ORDER[i];
    const value = parent[field];
    if (!value) {
      throw new Error(`Missing parent.${field} required before loading ${targetField}`);
    }
    const updates = valuesFromParent({ ...parent });
    updates[SELECT_BY_FIELD[field]] = value;
    const body = buildPostBody(state.form, updates, EVENT_BY_FIELD[field]);
    state = await sitePost(state.cookie, body);
  }

  return state;
}

function nextField(field: FieldName): FieldName | null {
  const index = FIELD_ORDER.indexOf(field);
  return index >= 0 && index < FIELD_ORDER.length - 1
    ? FIELD_ORDER[index + 1]
    : null;
}

function buildHint(field: FieldName, parent: Record<string, string>): string {
  const nf = nextField(field);
  if (!nf) {
    return "All values collected. Call fetch_goa_land_record with the selected codes.";
  }
  return `Pick one value, then request dropdown values for "${nf}" with parent updated.`;
}

export async function getGoaF114Options(
  field: FieldName,
  parent: Record<string, string> = {}
): Promise<OptionsResult> {
  if (!FIELD_ORDER.includes(field)) {
    throw new Error(`Invalid field "${field}" for goa-f114`);
  }

  let options: SelectOption[];
  if (field === "district") {
    const state = await siteGet("");
    options = parseSelectOptions(state.html, F.district);
  } else {
    const state = await cascadeToField(parent, field);
    options = parseSelectOptions(state.html, SELECT_BY_FIELD[field]);
  }

  return {
    source: "goa-f114",
    field,
    nextField: nextField(field),
    parent,
    options,
    hint: buildHint(field, parent),
  };
}

export const GOA_F114_FIELDS: FieldName[] = FIELD_ORDER;
