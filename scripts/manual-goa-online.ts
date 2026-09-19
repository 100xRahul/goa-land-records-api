/**
 * Opens Goa Online REV31 Property Register in a real browser.
 * You fill dropdowns (or pass --taluka etc.), solve captcha, and click Search.
 * When results load, this script saves JSON + optional preview PDF.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { chromium } from "playwright";
import { parseAspNetForm } from "../cloudflare-worker/src/aspnet";
import {
  buildMapUrl,
  extractGoaOnlineError,
  extractHiddenInputValue,
  extractPanelInnerHtml,
  searchSucceeded,
  stripHtmlToText,
} from "../cloudflare-worker/src/sources/goa-online-parse";
import {
  GOA_ONLINE_FIELDS,
  GOA_ONLINE_FORM_URL,
  GOA_ONLINE_REV31_URL,
} from "../cloudflare-worker/src/sources/goa-online-session";

const SELECTORS = {
  proceed: '[id*="lnkProceedApply"]',
  taluka: "#Main_drpTaluka",
  village: "#Main_drpVillage",
  survey: "#Main_drpSurveyNo",
  subdiv: "#Main_drpSubdivNo",
  encRequestId: "#Main_hdnEncRequestId",
  resultsPanel: "#Main_pnlAllPanels",
};

interface CliArgs {
  taluka?: string;
  village?: string;
  survey?: string;
  subdiv?: string;
  outDir?: string;
  timeoutMs: number;
}

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { timeoutMs: 15 * 60 * 1000 };
  for (const arg of argv) {
    if (arg.startsWith("--taluka=")) args.taluka = arg.slice("--taluka=".length);
    else if (arg.startsWith("--village=")) args.village = arg.slice("--village=".length);
    else if (arg.startsWith("--survey=")) args.survey = arg.slice("--survey=".length);
    else if (arg.startsWith("--subdiv=")) args.subdiv = arg.slice("--subdiv=".length);
    else if (arg.startsWith("--out=")) args.outDir = arg.slice("--out=".length);
    else if (arg.startsWith("--timeout=")) {
      args.timeoutMs = Number(arg.slice("--timeout=".length)) * 1000;
    }
  }
  return args;
}

async function waitForDropdownOptions(
  page: import("playwright").Page,
  selector: string,
  minOptions = 2
): Promise<void> {
  await page.waitForFunction(
    ({ sel, min }) => {
      const el = document.querySelector(sel) as HTMLSelectElement | null;
      return el && el.options.length >= min;
    },
    { sel: selector, min: minOptions },
    { timeout: 120_000 }
  );
}

async function selectIfProvided(
  page: import("playwright").Page,
  selector: string,
  value: string | undefined,
  waitForNext?: string
): Promise<void> {
  if (!value) return;
  await page.selectOption(selector, value);
  if (waitForNext) {
    await waitForDropdownOptions(page, waitForNext);
  }
}

async function waitForResults(
  page: import("playwright").Page,
  timeoutMs: number
): Promise<void> {
  await page.waitForFunction(
    () => {
      const enc = document.querySelector("#Main_hdnEncRequestId") as
        | HTMLInputElement
        | null;
      if (enc?.value) return true;

      const panel = document.querySelector("#Main_pnlAllPanels");
      if (!panel) return false;
      const text = (panel.textContent ?? "").replace(/\s+/g, " ").trim();
      return text.length > 200;
    },
    undefined,
    { timeout: timeoutMs }
  );
}

async function extractResults(html: string) {
  const form = parseAspNetForm(html);
  const error = extractGoaOnlineError(html);
  const ok = searchSucceeded(html, form);

  const encRequestId =
    form[GOA_ONLINE_FIELDS.encRequestId] ||
    extractHiddenInputValue(html, "Main_hdnEncRequestId");
  const villRorId =
    form[GOA_ONLINE_FIELDS.villRorId] ||
    extractHiddenInputValue(html, "Main_hdnVillRorId");
  const surveyNo =
    form[GOA_ONLINE_FIELDS.hdnSurvey] ||
    extractHiddenInputValue(html, "Main_hdnSurveyNo");
  const subdivNo =
    form[GOA_ONLINE_FIELDS.hdnSubdiv] ||
    extractHiddenInputValue(html, "Main_hdnSubDivNo");

  const panelHtml = extractPanelInnerHtml(html, "Main_pnlAllPanels");
  const htmlPreview = stripHtmlToText(panelHtml);
  const mapUrl = buildMapUrl(villRorId, surveyNo, subdivNo);

  return {
    success: ok,
    error: ok ? undefined : error || "Results panel not detected",
    htmlPreview,
    mapUrl,
    extras: {
      encRequestId,
      villRorId,
      surveyNo,
      subdivNo,
    },
    panelHtml,
  };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.resolve(
    args.outDir ?? path.join(process.cwd(), "output", `goa-online-${stamp}`)
  );
  await mkdir(outDir, { recursive: true });

  console.log("Launching browser...");
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext();
  const page = await context.newPage();

  try {
    console.log("Opening REV31 entry page...");
    await page.goto(GOA_ONLINE_REV31_URL, { waitUntil: "networkidle" });
    await page.waitForSelector(SELECTORS.proceed, { timeout: 120_000 });
    await page.click(SELECTORS.proceed);
    await page.waitForURL(/propertyregister/i, { timeout: 120_000 });
    await page.waitForSelector(SELECTORS.taluka, { timeout: 120_000 });

    if (args.taluka || args.village || args.survey || args.subdiv) {
      console.log("Prefilling dropdowns from CLI args...");
      await selectIfProvided(page, SELECTORS.taluka, args.taluka, SELECTORS.village);
      await selectIfProvided(page, SELECTORS.village, args.village, SELECTORS.survey);
      await selectIfProvided(page, SELECTORS.survey, args.survey, SELECTORS.subdiv);
      await selectIfProvided(page, SELECTORS.subdiv, args.subdiv);
    }

    console.log("");
    console.log("Browser is ready on the Property Register form.");
    console.log("1. Pick taluka / village / survey / subdiv (if not prefilled)");
    console.log("2. Enter the captcha");
    console.log('3. Click "Search"');
    console.log("");
    console.log(`Waiting up to ${Math.round(args.timeoutMs / 60000)} minutes for results...`);

    await waitForResults(page, args.timeoutMs);

    const html = await page.content();
    const result = await extractResults(html);

    await writeFile(path.join(outDir, "full-page.html"), html, "utf8");
    if (result.panelHtml) {
      await writeFile(path.join(outDir, "panel.html"), result.panelHtml, "utf8");
    }

    let pdfSaved = false;
    const encRequestId = result.extras.encRequestId;
    if (encRequestId) {
      const pdfUrl = `https://goaonline.gov.in/ashx/propRegPreview.ashx?_requestId=${encodeURIComponent(encRequestId)}`;
      const response = await context.request.get(pdfUrl, {
        headers: { Referer: GOA_ONLINE_FORM_URL },
      });
      const bytes = await response.body();
      const isPdf =
        bytes.length >= 4 &&
        bytes[0] === 0x25 &&
        bytes[1] === 0x50 &&
        bytes[2] === 0x44 &&
        bytes[3] === 0x46;
      if (response.ok() && isPdf) {
        await writeFile(path.join(outDir, "preview.pdf"), bytes);
        pdfSaved = true;
      }
    }

    const payload = {
      source: "goa-online-property-register",
      capturedAt: new Date().toISOString(),
      success: result.success,
      error: result.error,
      htmlPreview: result.htmlPreview,
      mapUrl: result.mapUrl,
      extras: result.extras,
      files: {
        fullPageHtml: path.join(outDir, "full-page.html"),
        panelHtml: result.panelHtml ? path.join(outDir, "panel.html") : null,
        previewPdf: pdfSaved ? path.join(outDir, "preview.pdf") : null,
      },
    };

    await writeFile(
      path.join(outDir, "result.json"),
      JSON.stringify(payload, null, 2),
      "utf8"
    );

    console.log("");
    if (result.success) {
      console.log("Results captured successfully.");
      console.log(`Output folder: ${outDir}`);
      if (result.mapUrl) console.log(`Map URL: ${result.mapUrl}`);
      if (pdfSaved) console.log("Preview PDF saved.");
      if (result.htmlPreview) {
        console.log("");
        console.log("--- preview (first 800 chars) ---");
        console.log(result.htmlPreview.slice(0, 800));
      }
    } else {
      console.log("Page changed but results were not detected clearly.");
      console.log(`Saved HTML anyway: ${outDir}`);
      if (result.error) console.log(`Message: ${result.error}`);
    }
  } finally {
    console.log("");
    console.log("Closing browser in 5 seconds...");
    await page.waitForTimeout(5000);
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
