import type { OcrConfig, FetchResult } from "./types";

/** Must enter via REV31 Proceed — direct URL redirects to logout. */
export const GOA_ONLINE_FORM_URL =
  "https://goaonline.gov.in/Appln/Uil/propertyregister?_Key=&_Mode=&_cscKey=&__cscKey=";

export const GOA_ONLINE_PROPERTY_REGISTER_URL = GOA_ONLINE_FORM_URL;

export const GOA_ONLINE_REV31_URL =
  "https://goaonline.gov.in/Appln/UIL/DeptServices?__DocId=REV&__ServiceId=REV31";

export interface GoaOnlinePropertyRegisterInput {
  taluka: string;
  village: string;
  survey: string;
  subdiv: string;
  registrationNo?: string;
  wardNo?: string;
  houseNo?: string;
}

/**
 * Goa Online Property Register (REV31).
 *
 * Expected flow when the site is healthy:
 * 1. Open propertyregister URL (or DeptServices → "Proceed to View")
 * 2. Select taluka, village, survey, subdivision (names, not DSLR codes)
 * 3. OCR captcha from /Appln/Capcha?id=...
 * 4. Search → preview PDF / register data
 *
 * As of Sep 2026 the site often redirects to logoutPg — enable in registry when stable.
 */
export async function fetchGoaOnlinePropertyRegister(
  _input: GoaOnlinePropertyRegisterInput,
  _ocr: OcrConfig
): Promise<FetchResult> {
  throw new Error(
    "Goa Online Property Register is temporarily unavailable (site redirects to logout / times out). " +
      "Source is scaffolded at goa-online-property-register.ts — enable once goaonline.gov.in is stable."
  );
}
