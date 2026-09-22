import { Effect } from "effect"

import {
  buildAsyncPostBody,
  buildPostBody,
  parseAspNetForm,
} from "../aspnet"
import { LogoutError, SiteError } from "../errors"
import { type FormFields } from "../form"
import { fetchBytes } from "../http"
import { extractVisualBytes, type VisualBytes } from "../media"
import { Ocr } from "../services"
import {
  applyAjaxDelta,
  isAjaxDelta,
  parseAjaxDelta,
} from "./goa-online-ajax"

/** Must enter via REV31 Proceed — direct URL redirects to logout. */
export const GOA_ONLINE_FORM_URL =
  "https://goaonline.gov.in/Appln/UIL/propertyregister?_Key=&_Mode=&_cscKey=&__cscKey="

export const GOA_ONLINE_REV31_URL =
  "https://goaonline.gov.in/Appln/UIL/DeptServices?__DocId=REV&__ServiceId=REV31"

export const GOA_ONLINE_USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36"

export const GOA_ONLINE_FIELDS = {
  taluka: "ctl00$Main$drpTaluka",
  village: "ctl00$Main$drpVillage",
  survey: "ctl00$Main$drpSurveyNo",
  subdiv: "ctl00$Main$drpSubdivNo",
  captcha: "ctl00$Main$txtCodeNumberTextBox",
  regNo: "ctl00$Main$txtRegNo",
  wardNo: "ctl00$Main$txtWardNo",
  houseNo: "ctl00$Main$txtHouseNo",
  searchBtn: "ctl00$Main$btnSave",
  previewBtn: "ctl00$Main$btnPreview",
  encRequestId: "ctl00$Main$hdnEncRequestId",
  villRorId: "ctl00$Main$hdnVillRorId",
  hdnSurvey: "ctl00$Main$hdnSurveyNo",
  hdnSubdiv: "ctl00$Main$hdnSubDivNo",
}

export const GOA_ONLINE_FIELD_ORDER = [
  "taluka",
  "village",
  "survey",
  "subdiv",
] as const

export type GoaOnlineFieldName = (typeof GOA_ONLINE_FIELD_ORDER)[number]

const DROPDOWN_UPDATE_PANEL = "ctl00$Main$upddrp"

const AJAX_EVENT_FIELDS: GoaOnlineFieldName[] = ["taluka", "village", "survey"]

export type GoaOnlineSessionState = {
  cookie: string
  form: FormFields
  html: string
  formUrl: string
}

export type GoaOnlineCaptcha = {
  cookie: string
  bytes: ArrayBuffer
  contentType: string
}

export type GoaOnlinePreviewDocument = {
  cookie: string
  document: VisualBytes
}

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)

  return copy.buffer
}

const assertNotLogout = Effect.fn("assertNotLogout")(function* (html: string) {
  if (/logged out/i.test(html)) {
    return yield* new LogoutError({
      message:
        "Goa Online returned logout page. Use DeptServices REV31 entry, not direct propertyregister URL.",
    })
  }
})

export const goaOnlineGet = Effect.fn("goaOnlineGet")(function* (
  cookie: string,
  url: string
) {
  const result = yield* fetchBytes({
    method: "GET",
    url,
    cookie,
    headers: {},
  })

  yield* assertNotLogout(result.text)

  return {
    cookie: result.cookie,
    form: parseAspNetForm(result.text),
    html: result.text,
    formUrl: result.url,
  } satisfies GoaOnlineSessionState
})

export const goaOnlinePost = Effect.fn("goaOnlinePost")(function* (
  cookie: string,
  url: string,
  body: string,
  referer: string
) {
  const result = yield* fetchBytes({
    method: "POST",
    url,
    cookie,
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
      Referer: referer,
      Origin: "https://goaonline.gov.in",
    },
    body,
  })

  yield* assertNotLogout(result.text)

  return {
    cookie: result.cookie,
    form: parseAspNetForm(result.text),
    html: result.text,
    formUrl: result.url,
  } satisfies GoaOnlineSessionState
})

export const goaOnlineAsyncPost = Effect.fn("goaOnlineAsyncPost")(function* (
  state: GoaOnlineSessionState,
  eventTarget: string,
  updates: FormFields,
  updatePanel = DROPDOWN_UPDATE_PANEL
) {
  const body = buildAsyncPostBody(state.form, updates, eventTarget, updatePanel)

  const result = yield* fetchBytes({
    method: "POST",
    url: state.formUrl,
    cookie: state.cookie,
    headers: {
      "Content-Type": "application/x-www-form-urlencoded; charset=UTF-8",
      Referer: state.formUrl,
      Origin: "https://goaonline.gov.in",
      "X-MicrosoftAjax": "Delta=true",
      "X-Requested-With": "XMLHttpRequest",
    },
    body,
  })

  if (result.text.includes("pageRedirect") && result.text.includes("ErrorPage")) {
    return yield* new SiteError({
      message: "Goa Online async postback failed (ErrorPage redirect)",
    })
  }

  if (!isAjaxDelta(result.text)) {
    yield* assertNotLogout(result.text)

    return {
      cookie: result.cookie,
      form: parseAspNetForm(result.text),
      html: result.text,
      formUrl: result.url || state.formUrl,
    } satisfies GoaOnlineSessionState
  }

  const delta = parseAjaxDelta(result.text)
  const merged = applyAjaxDelta(state.form, state.html, delta)
  const parsed = parseAspNetForm(merged.html)

  return {
    cookie: result.cookie,
    form: { ...parsed, ...merged.form },
    html: merged.html,
    formUrl: state.formUrl,
  } satisfies GoaOnlineSessionState
})

export const enterGoaOnlinePropertyRegister = Effect.fn(
  "enterGoaOnlinePropertyRegister"
)(function* () {
  const entry = yield* goaOnlineGet("", GOA_ONLINE_REV31_URL)

  const proceedBody = buildPostBody(
    entry.form,
    {},
    "ctl00$cphBody$gvService$ctl02$lnkProceedApply"
  )

  const form = yield* goaOnlinePost(
    entry.cookie,
    GOA_ONLINE_REV31_URL,
    proceedBody,
    GOA_ONLINE_REV31_URL
  )

  if (!/Main_drpTaluka/i.test(form.html)) {
    return yield* new SiteError({
      message:
        "Could not open Property Register form. Goa Online may be down or blocking automated access.",
    })
  }

  return form
})

export function dropdownValues(
  values: Partial<Record<GoaOnlineFieldName, string>>,
  include?: GoaOnlineFieldName[]
): FormFields {
  const fields = include ?? GOA_ONLINE_FIELD_ORDER
  const out: FormFields = {}

  for (const field of fields) {
    const value = values[field]

    if (value !== undefined && value !== "") {
      out[GOA_ONLINE_FIELDS[field]] = value
    }
  }

  return out
}

export const cascadeGoaOnlineDropdowns = Effect.fn("cascadeGoaOnlineDropdowns")(
  function* (values: Record<GoaOnlineFieldName, string>) {
    let state = yield* enterGoaOnlinePropertyRegister()

    for (const field of AJAX_EVENT_FIELDS) {
      const eventTarget = GOA_ONLINE_FIELDS[field]

      const include = GOA_ONLINE_FIELD_ORDER.slice(
        0,
        GOA_ONLINE_FIELD_ORDER.indexOf(field) + 1
      )

      state = yield* goaOnlineAsyncPost(
        state,
        eventTarget,
        dropdownValues(values, include)
      )
    }

    state.form[GOA_ONLINE_FIELDS.subdiv] = values.subdiv

    return state
  }
)

export const captchaImageUrl = Effect.fn("captchaImageUrl")(function* (
  html: string
) {
  const match = html.match(/id="Main_imgCap"[^>]*\bsrc="([^"]+)"/i)

  if (!match) {
    return yield* new SiteError({
      message: "Captcha image not found on Property Register form",
    })
  }

  return new URL(match[1], GOA_ONLINE_FORM_URL).href
})

export const fetchGoaOnlineCaptcha = Effect.fn("fetchGoaOnlineCaptcha")(
  function* (cookie: string, html: string) {
    const url = yield* captchaImageUrl(html)

    const result = yield* fetchBytes({
      method: "GET",
      url,
      cookie,
      headers: {},
    })

    return {
      cookie: result.cookie,
      bytes: toArrayBuffer(result.bytes),
      contentType: "image/png",
    } satisfies GoaOnlineCaptcha
  }
)

export const solveGoaOnlineCaptcha = Effect.fn("solveGoaOnlineCaptcha")(
  function* (captchaBytes: ArrayBuffer, contentType: string) {
    const ocr = yield* Ocr

    return yield* ocr.solve(captchaBytes, contentType)
  }
)

export const fetchGoaOnlinePreviewPdf = Effect.fn("fetchGoaOnlinePreviewPdf")(
  function* (cookie: string, encRequestId: string) {
    const url = `https://goaonline.gov.in/ashx/propRegPreview.ashx?_requestId=${encodeURIComponent(encRequestId)}`

    const result = yield* fetchBytes({
      method: "GET",
      url,
      cookie,
      headers: {
        Referer: GOA_ONLINE_FORM_URL,
      },
    })

    const document = extractVisualBytes(result.bytes)

    if (!document) {
      return yield* new SiteError({
        message: "Preview endpoint did not return a PDF or image",
      })
    }

    return {
      cookie: result.cookie,
      document,
    } satisfies GoaOnlinePreviewDocument
  }
)
