import { type FormFields } from "../form"

export function extractHiddenInputValue(html: string, id: string): string {
  const patterns = [
    new RegExp(`id="${id}"[^>]*\\bvalue="([^"]*)"`, "i"),
    new RegExp(`name="[^"]*"[^>]*id="${id}"[^>]*\\bvalue="([^"]*)"`, "i"),
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);

    if (match) return match[1];
  }

  return "";
}

export function extractPanelInnerHtml(html: string, panelId: string): string {
  const marker = `id="${panelId}"`;
  const start = html.indexOf(marker);

  if (start < 0) return "";

  const openEnd = html.indexOf(">", start);

  if (openEnd < 0) return "";

  let depth = 1;
  let pos = openEnd + 1;
  const tagRe = /<(\/?)div\b/gi;
  tagRe.lastIndex = pos;

  let match: RegExpExecArray | null;

  while ((match = tagRe.exec(html)) !== null) {
    if (match[1] === "/") depth -= 1;
    else depth += 1;

    if (depth === 0) {
      return html.slice(openEnd + 1, match.index).trim();
    }
  }

  return "";
}

export function stripHtmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|tr|h\d|li)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

function htmlWithoutScripts(html: string): string {
  return html.replace(/<script[\s\S]*?<\/script>/gi, " ");
}

export function extractGoaOnlineError(html: string): string {
  const visibleHtml = htmlWithoutScripts(html);

  const patterns = [
    /id="Main_lblMsg"[^>]*>([^<]+)</i,
    /class="[^"]*alert[^"]*"[^>]*>([\s\S]*?)<\//i,
    /Incorrect captcha/i,
    /invalid captcha/i,
    /no record/i,
    /not found/i,
  ];

  for (const pattern of patterns) {
    const match = visibleHtml.match(pattern);

    if (match) {
      const text = stripHtmlToText(match[1] ?? match[0]);

      if (text) return text;
    }
  }

  return "";
}

export function searchSucceeded(html: string, form: FormFields): boolean {
  const encId =
    form["ctl00$Main$hdnEncRequestId"] ??
    extractHiddenInputValue(html, "Main_hdnEncRequestId");

  if (encId) return true;

  const panel = extractPanelInnerHtml(html, "Main_pnlAllPanels");

  if (panel.length > 200) return true;

  return /hideSearchPanel\(\)/i.test(html) && /Main_pnlAllPanels/i.test(html);
}

export function buildMapUrl(
  villRorId: string,
  surveyNo: string,
  subdiv: string
): string | undefined {
  if (!villRorId || !surveyNo || !subdiv) return undefined;

  return `https://onemapgoagis.goa.gov.in/pdf/landreg/${villRorId}/${surveyNo}/${subdiv}`;
}

export type PanelPlanImage = {
  readonly id: string;
  readonly label: string;
  readonly stem: string;
  readonly src: string;
};

/** Department plan images embedded in the post-search results panel. */
export const PANEL_PLAN_IMAGES: ReadonlyArray<{
  readonly id: string;
  readonly label: string;
  readonly stem: string;
}> = [
  {
    id: "Main_imgTcpPlan",
    label: "Town and Country Planning Department",
    stem: "tcp-plan",
  },
  {
    id: "Main_imgSurveyPlan",
    label: "Survey plan",
    stem: "survey-plan",
  },
  {
    id: "Main_imgDslrPlan",
    label: "Record of Rights plan",
    stem: "dslr-plan",
  },
];

export function extractElementSrc(html: string, elementId: string): string {
  const patterns = [
    new RegExp(`id="${elementId}"[^>]*\\bsrc="([^"]*)"`, "i"),
    new RegExp(`id="${elementId}"[^>]*\\bsrc='([^']*)'`, "i"),
  ];

  for (const pattern of patterns) {
    const match = html.match(pattern);

    if (match?.[1]) return match[1];
  }

  return "";
}

export function extractPanelPlanImages(panelHtml: string): PanelPlanImage[] {
  const images: PanelPlanImage[] = [];

  for (const plan of PANEL_PLAN_IMAGES) {
    const src = extractElementSrc(panelHtml, plan.id).trim();

    if (!src || src === "about:blank") continue;

    images.push({ ...plan, src });
  }

  return images;
}
