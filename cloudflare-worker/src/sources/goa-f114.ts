import {
  buildPostBody,
  extractErrorMessage,
  mergeSetCookie,
  parseAspNetForm,
} from "../aspnet";

const BASE_URL = "https://dslr.goa.gov.in/f114new.aspx";
const CAPTCHA_URL = "https://dslr.goa.gov.in/Captcha.aspx";
const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const F = {
  district: "ctl00$ContentPlaceHolder1$ddlDistrict",
  taluka: "ctl00$ContentPlaceHolder1$DDtaluka",
  village: "ctl00$ContentPlaceHolder1$DDVillage",
  survey: "ctl00$ContentPlaceHolder1$DDSurvey",
  subdiv: "ctl00$ContentPlaceHolder1$DDSubdiv",
  captcha: "ctl00$ContentPlaceHolder1$txtCaptcha",
  ruralUrban: "ctl00$ContentPlaceHolder1$grpRuralUrban",
  viewBtn: "ctl00$ContentPlaceHolder1$btnView",
};

export interface LandRecordInput {
  district: string;
  taluka: string;
  village: string;
  survey: string;
  subdiv: string;
}

interface SessionState {
  cookie: string;
  form: Record<string, string>;
}

function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

function extractPdfFromBytes(bytes: Uint8Array): ArrayBuffer | null {
  if (isPdf(bytes)) {
    return bytes.slice().buffer;
  }

  let start = -1;
  for (let i = 0; i <= bytes.length - 4; i += 1) {
    if (isPdf(bytes.subarray(i, i + 4))) {
      start = i;
      break;
    }
  }

  if (start < 0) return null;

  for (let i = bytes.length - 5; i >= start; i -= 1) {
    if (
      bytes[i] === 0x25 &&
      bytes[i + 1] === 0x25 &&
      bytes[i + 2] === 0x45 &&
      bytes[i + 3] === 0x4f &&
      bytes[i + 4] === 0x46
    ) {
      return bytes.slice(start, i + 5).buffer;
    }
  }

  return null;
}

async function siteGetHtml(
  cookie: string,
  url = BASE_URL
): Promise<{ cookie: string; text: string }> {
  const headers = new Headers({ "User-Agent": USER_AGENT });
  if (cookie) headers.set("Cookie", cookie);

  const response = await fetch(url, { method: "GET", headers });
  const text = await response.text();
  const nextCookie = mergeSetCookie(
    cookie,
    response.headers.get("set-cookie")
  );

  if (!response.ok) {
    throw new Error(`Goa site GET failed (${response.status})`);
  }

  return { cookie: nextCookie, text };
}

async function sitePostHtml(
  cookie: string,
  body: string
): Promise<{ cookie: string; text: string; bytes: Uint8Array }> {
  const headers = new Headers({
    "User-Agent": USER_AGENT,
    "Content-Type": "application/x-www-form-urlencoded",
  });
  if (cookie) headers.set("Cookie", cookie);

  const response = await fetch(BASE_URL, { method: "POST", headers, body });
  const bytes = new Uint8Array(await response.arrayBuffer());
  const text = new TextDecoder("utf-8").decode(bytes);
  const nextCookie = mergeSetCookie(
    cookie,
    response.headers.get("set-cookie")
  );

  if (!response.ok) {
    throw new Error(`Goa site POST failed (${response.status})`);
  }

  return { cookie: nextCookie, text, bytes };
}

async function postBack(
  state: SessionState,
  eventTarget: string,
  updates: Record<string, string>
): Promise<SessionState> {
  const body = buildPostBody(state.form, updates, eventTarget);
  const result = await sitePostHtml(state.cookie, body);
  return {
    cookie: result.cookie,
    form: parseAspNetForm(result.text),
  };
}

async function fetchCaptcha(cookie: string): Promise<{
  cookie: string;
  bytes: ArrayBuffer;
}> {
  const headers = new Headers({ "User-Agent": USER_AGENT });
  if (cookie) headers.set("Cookie", cookie);

  const response = await fetch(CAPTCHA_URL, { method: "GET", headers });
  const bytes = await response.arrayBuffer();
  const nextCookie = mergeSetCookie(
    cookie,
    response.headers.get("set-cookie")
  );

  if (!response.ok) {
    throw new Error(`Captcha fetch failed (${response.status})`);
  }

  return { cookie: nextCookie, bytes };
}

async function solveCaptcha(
  captchaBytes: ArrayBuffer,
  ocrServerUrl: string,
  ocrApiKey: string
): Promise<string> {
  const headers: Record<string, string> = {
    "Content-Type": "image/gif",
  };
  if (ocrApiKey) headers["X-API-Key"] = ocrApiKey;

  const response = await fetch(ocrServerUrl, {
    method: "POST",
    headers,
    body: captchaBytes,
  });

  if (!response.ok) {
    const detail = await response.text();
    throw new Error(`OCR server error (${response.status}): ${detail}`);
  }

  const json = (await response.json()) as { text?: string; error?: string };
  const text = (json.text ?? "").replace(/\s+/g, "").trim();

  if (!text) {
    throw new Error(json.error || "OCR server returned empty text");
  }

  return text;
}

export async function fetchLandRecordPdf(
  input: LandRecordInput,
  ocrServerUrl: string,
  ocrApiKey: string,
  maxAttempts = 3
): Promise<{ pdf: ArrayBuffer; captchaAttempts: number }> {
  let captchaAttempts = 0;

  const initial = await siteGetHtml("");
  let state: SessionState = {
    cookie: initial.cookie,
    form: parseAspNetForm(initial.text),
  };

  if (!state.form[F.ruralUrban]) {
    state.form[F.ruralUrban] = "rbtnRural";
  }

  const values: Record<string, string> = {
    [F.district]: input.district,
    [F.taluka]: input.taluka,
    [F.village]: input.village,
    [F.survey]: input.survey,
    [F.subdiv]: input.subdiv,
  };

  const steps: Array<[string, string]> = [
    [F.district, F.district],
    [F.taluka, F.taluka],
    [F.village, F.village],
    [F.survey, F.survey],
    [F.subdiv, F.subdiv],
  ];

  for (const [eventTarget, field] of steps) {
    state = await postBack(state, eventTarget, values);
  }

  while (captchaAttempts < maxAttempts) {
    captchaAttempts += 1;

    const captcha = await fetchCaptcha(state.cookie);
    state.cookie = captcha.cookie;

    const captchaText = await solveCaptcha(
      captcha.bytes,
      ocrServerUrl,
      ocrApiKey
    );

    const submitBody = buildPostBody(
      state.form,
      {
        ...values,
        [F.captcha]: captchaText,
      },
      "",
      { name: F.viewBtn, value: "View Details" }
    );

    const submit = await sitePostHtml(state.cookie, submitBody);
    state.cookie = submit.cookie;
    state.form = parseAspNetForm(submit.text);

    const error = extractErrorMessage(submit.text).toLowerCase();
    if (error.includes("invalid captcha") || error.includes("captcha")) {
      if (captchaAttempts >= maxAttempts) {
        throw new Error(
          `Captcha failed after ${maxAttempts} attempts: ${extractErrorMessage(submit.text)}`
        );
      }
      continue;
    }

    const pdf = extractPdfFromBytes(submit.bytes);
    if (pdf) {
      return { pdf, captchaAttempts };
    }

    const otherError = extractErrorMessage(submit.text);
    if (otherError) {
      throw new Error(otherError);
    }

    throw new Error(
      "Submit succeeded but no PDF was found in the response. The site may have changed."
    );
  }

  throw new Error("Unable to fetch land record");
}
