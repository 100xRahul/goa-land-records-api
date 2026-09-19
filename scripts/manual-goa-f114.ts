/**
 * Opens Goa DSLR Form I & XIV in a real browser.
 * You fill dropdowns (or pass CLI args), solve captcha, and click View Details.
 * On success the site redirects to rorpage.aspx and loads the RoR as a PDF in rorview.aspx.
 */
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  chromium,
  type BrowserContext,
  type Page,
  type Response,
} from "playwright";
import { stripHtmlToText } from "../cloudflare-worker/src/sources/goa-online-parse";

const BASE_URL = "https://dslr.goa.gov.in/f114new.aspx";
const ROR_PAGE_URL = "https://dslr.goa.gov.in/rorpage.aspx";
const ROR_VIEW_URL = "https://dslr.goa.gov.in/rorview.aspx";

const SELECTORS = {
  district: "#ContentPlaceHolder1_ddlDistrict",
  taluka: "#ContentPlaceHolder1_DDtaluka",
  village: "#ContentPlaceHolder1_DDVillage",
  survey: "#ContentPlaceHolder1_DDSurvey",
  subdiv: "#ContentPlaceHolder1_DDSubdiv",
  message: "#ContentPlaceHolder1_lblmessage",
};

interface CliArgs {
  district?: string;
  taluka?: string;
  village?: string;
  survey?: string;
  subdiv?: string;
  outDir?: string;
  timeoutMs: number;
}

type SubmitResult =
  | { kind: "pdf"; pdf: Uint8Array; source: string }
  | { kind: "ror"; html: string; pageUrl: string }
  | { kind: "error"; html: string; message: string };

function parseArgs(argv: string[]): CliArgs {
  const args: CliArgs = { timeoutMs: 15 * 60 * 1000 };
  for (const arg of argv) {
    if (arg.startsWith("--district=")) args.district = arg.slice("--district=".length);
    else if (arg.startsWith("--taluka=")) args.taluka = arg.slice("--taluka=".length);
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

function isPdf(bytes: Uint8Array): boolean {
  return (
    bytes.length > 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46
  );
}

function extractPdfFromBytes(bytes: Uint8Array): Uint8Array | null {
  if (isPdf(bytes)) return bytes;

  for (let i = 0; i <= bytes.length - 4; i += 1) {
    if (!isPdf(bytes.subarray(i, i + 4))) continue;
    for (let j = bytes.length - 5; j >= i; j -= 1) {
      if (
        bytes[j] === 0x25 &&
        bytes[j + 1] === 0x25 &&
        bytes[j + 2] === 0x45 &&
        bytes[j + 3] === 0x4f &&
        bytes[j + 4] === 0x46
      ) {
        return bytes.slice(i, j + 5);
      }
    }
  }

  return null;
}

async function readResponseBytes(response: Response): Promise<Uint8Array | null> {
  if (response.status() >= 300 && response.status() < 400) return null;
  try {
    return new Uint8Array(await response.body());
  } catch {
    return null;
  }
}

async function waitForDropdownOptions(
  page: Page,
  selector: string,
  minOptions = 2
): Promise<void> {
  await page.waitForFunction(
    ({ sel, min }) => {
      const el = document.querySelector(sel) as HTMLSelectElement | null;
      return el && !el.disabled && el.options.length >= min;
    },
    { sel: selector, min: minOptions },
    { timeout: 120_000 }
  );
}

async function selectIfProvided(
  page: Page,
  selector: string,
  value: string | undefined,
  waitForNext?: string
): Promise<void> {
  if (!value) return;
  await page.selectOption(selector, value);
  await page.waitForLoadState("networkidle");
  if (waitForNext) {
    await waitForDropdownOptions(page, waitForNext);
  }
}

async function fetchRorPdfFromSession(
  context: BrowserContext
): Promise<Uint8Array | null> {
  const response = await context.request.get(ROR_VIEW_URL);
  const bytes = new Uint8Array(await response.body());
  return extractPdfFromBytes(bytes);
}

async function getRorFrameHtml(page: Page): Promise<string> {
  const frame =
    page.frame({ url: /rorview\.aspx/i }) ??
    page.frames().find((f) => /rorview\.aspx/i.test(f.url()));
  if (frame) {
    await frame.waitForLoadState("domcontentloaded");
    return frame.content();
  }
  return page.content();
}

async function waitForSubmitResult(
  page: Page,
  context: BrowserContext,
  timeoutMs: number
): Promise<SubmitResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let sawRorPage = false;

    const finish = (result: SubmitResult) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(result);
    };

    const fail = (error: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(error);
    };

    const timer = setTimeout(() => {
      fail(new Error("Timed out waiting for RoR PDF, viewer page, or error message"));
    }, timeoutMs);

    const tryCaptureRor = async () => {
      await page.waitForTimeout(2500);

      const sessionPdf = await fetchRorPdfFromSession(context);
      if (sessionPdf) {
        finish({ kind: "pdf", pdf: sessionPdf, source: "rorview-session-get" });
        return;
      }

      const html = await getRorFrameHtml(page);
      if (/failed to complete your request/i.test(html)) {
        fail(new Error("DSLR RoR viewer returned an error page"));
        return;
      }

      finish({ kind: "ror", html, pageUrl: page.url() });
    };

    const onResponse = async (response: Response) => {
      const bytes = await readResponseBytes(response);
      if (!bytes) return;

      const pdf = extractPdfFromBytes(bytes);
      if (pdf) {
        const url = response.url();
        const source = url.includes("rorview.aspx")
          ? "rorview-network"
          : url.includes("f114new.aspx")
            ? "f114-post"
            : "network";
        finish({ kind: "pdf", pdf, source });
        return;
      }

      if (
        response.request().method() !== "POST" ||
        !response.url().includes("f114new.aspx")
      ) {
        return;
      }

      const html = new TextDecoder("utf-8").decode(bytes);
      const message = await page.locator(SELECTORS.message).innerText().catch(() => "");
      if (message.trim() || /invalid captcha/i.test(html)) {
        finish({ kind: "error", html, message: message.trim() });
      }
    };

    const cleanup = () => {
      clearTimeout(timer);
      page.off("response", onResponse);
    };

    page.on("response", onResponse);
    page.waitForURL(/rorpage\.aspx/i, { timeout: timeoutMs }).then(async () => {
      sawRorPage = true;
      if (!settled) await tryCaptureRor();
    }).catch(() => {
      if (!sawRorPage && !settled) {
        // Main timer handles overall timeout.
      }
    });
  });
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const stamp = new Date().toISOString().replace(/[:.]/g, "-");
  const outDir = path.resolve(
    args.outDir ?? path.join(process.cwd(), "output", `goa-f114-${stamp}`)
  );
  await mkdir(outDir, { recursive: true });

  console.log("Launching browser...");
  const browser = await chromium.launch({ headless: false });
  const context = await browser.newContext({ acceptDownloads: true });
  const page = await context.newPage();

  try {
    console.log("Opening DSLR Form I & XIV...");
    await page.goto(BASE_URL, { waitUntil: "networkidle" });
    await page.waitForSelector(SELECTORS.district, { timeout: 120_000 });

    if (args.district || args.taluka || args.village || args.survey || args.subdiv) {
      console.log("Prefilling dropdowns from CLI args...");
      await selectIfProvided(page, SELECTORS.district, args.district, SELECTORS.taluka);
      await selectIfProvided(page, SELECTORS.taluka, args.taluka, SELECTORS.village);
      await selectIfProvided(page, SELECTORS.village, args.village, SELECTORS.survey);
      await selectIfProvided(page, SELECTORS.survey, args.survey, SELECTORS.subdiv);
      await selectIfProvided(page, SELECTORS.subdiv, args.subdiv);
    }

    console.log("");
    console.log("Browser is ready on the Form I & XIV page.");
    console.log("1. Pick district / taluka / village / survey / subdiv (if not prefilled)");
    console.log("2. Enter the captcha");
    console.log('3. Click "View Details"');
    console.log("");
    console.log(`Waiting up to ${Math.round(args.timeoutMs / 60000)} minutes for RoR PDF...`);

    const result = await waitForSubmitResult(page, context, args.timeoutMs);
    const payload: Record<string, unknown> = {
      source: "goa-f114",
      capturedAt: new Date().toISOString(),
      success: result.kind !== "error",
      files: {},
    };

    if (result.kind === "pdf") {
      const pdfPath = path.join(outDir, "record.pdf");
      await writeFile(pdfPath, result.pdf);
      payload.files = { pdf: pdfPath };
      payload.extras = { pdfSource: result.source };
      console.log("");
      console.log("PDF captured successfully.");
      console.log(`Saved: ${pdfPath}`);
      console.log(`Size: ${result.pdf.byteLength} bytes`);
      console.log(`Source: ${result.source}`);
    } else if (result.kind === "ror") {
      const htmlPath = path.join(outDir, "ror-view.html");
      const preview = stripHtmlToText(result.html);
      await writeFile(htmlPath, result.html, "utf8");
      payload.htmlPreview = preview;
      payload.extras = {
        rorPageUrl: ROR_PAGE_URL,
        rorViewUrl: ROR_VIEW_URL,
        capturedFrom: result.pageUrl,
      };
      payload.files = { rorViewHtml: htmlPath };
      console.log("");
      console.log("RoR viewer reached but PDF bytes were not captured.");
      console.log(`Saved frame HTML: ${htmlPath}`);
      console.log(`Page URL: ${result.pageUrl || ROR_PAGE_URL}`);
    } else {
      const htmlPath = path.join(outDir, "response.html");
      await writeFile(htmlPath, result.html || (await page.content()), "utf8");
      payload.error = result.message;
      payload.files = { responseHtml: htmlPath };
      console.log("");
      console.log("Submit failed.");
      if (result.message) console.log(`Site message: ${result.message}`);
      console.log(`Saved response HTML: ${htmlPath}`);
    }

    await writeFile(
      path.join(outDir, "result.json"),
      JSON.stringify(payload, null, 2),
      "utf8"
    );
    console.log(`Output folder: ${outDir}`);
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
