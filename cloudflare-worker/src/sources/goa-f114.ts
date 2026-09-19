import { Effect, Predicate, Ref } from "effect"

import { buildPostBody, extractErrorMessage, parseAspNetForm } from "../aspnet"
import { type AppError, CaptchaError, SiteError } from "../errors"
import { type FormFields } from "../form"
import { fetchBytes } from "../http"
import { extractVisualBytes, type VisualBytes } from "../media"
import { Ocr } from "../services"
import { stripHtmlToText } from "./goa-online-parse"

const BASE_URL = "https://dslr.goa.gov.in/f114new.aspx"

const CAPTCHA_URL = "https://dslr.goa.gov.in/Captcha.aspx"

const ROR_PAGE_URL = "https://dslr.goa.gov.in/rorpage.aspx"

const ROR_VIEW_URL = "https://dslr.goa.gov.in/rorview.aspx"

const F = {
  district: "ctl00$ContentPlaceHolder1$ddlDistrict",
  taluka: "ctl00$ContentPlaceHolder1$DDtaluka",
  village: "ctl00$ContentPlaceHolder1$DDVillage",
  survey: "ctl00$ContentPlaceHolder1$DDSurvey",
  subdiv: "ctl00$ContentPlaceHolder1$DDSubdiv",
  captcha: "ctl00$ContentPlaceHolder1$txtCaptcha",
  ruralUrban: "ctl00$ContentPlaceHolder1$grpRuralUrban",
  viewBtn: "ctl00$ContentPlaceHolder1$btnView",
}

/**
 * Postback targets. Subdiv is deliberately absent: no dropdown depends on it
 * and the submit body carries every value anyway, so its postback was a round
 * trip to the portal that changed nothing.
 */
const CASCADE_TARGETS = [F.district, F.taluka, F.village, F.survey] as const

export interface LandRecordInput {
  district: string
  taluka: string
  village: string
  survey: string
  subdiv: string
}

export type LandRecordResult = {
  readonly document: VisualBytes | undefined
  readonly captchaAttempts: number
  readonly htmlPreview?: string
  readonly extras?: FormFields
}

type SessionState = {
  readonly cookie: string
  readonly form: FormFields
}

const withRuralUrban = (form: FormFields): FormFields => {
  if (form[F.ruralUrban]) {
    return form
  }

  return { ...form, [F.ruralUrban]: "rbtnRural" }
}

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)

  return copy.buffer
}

const isRorViewerError = (html: string): boolean =>
  /failed to complete your request/i.test(html)

const isCaptchaMessage = (message: string): boolean => {
  const lower = message.toLowerCase()

  return lower.includes("invalid captcha") || lower.includes("captcha")
}

const isRorPage = (url: string, html: string): boolean =>
  /rorpage\.aspx/i.test(url) || /rorpage\.aspx/i.test(html)

const siteGet = Effect.fn("goaF114Get")(function* (cookie: string, url = BASE_URL) {
  return yield* fetchBytes({
    method: "GET",
    url,
    cookie,
    headers: {},
  })
})

const sitePost = Effect.fn("goaF114Post")(function* (cookie: string, body: string) {
  return yield* fetchBytes({
    method: "POST",
    url: BASE_URL,
    cookie,
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body,
  })
})

const postBack = Effect.fn("goaF114PostBack")(function* (
  state: SessionState,
  eventTarget: string,
  updates: FormFields
) {
  const body = buildPostBody(state.form, updates, eventTarget)
  const result = yield* sitePost(state.cookie, body)

  return {
    cookie: result.cookie,
    form: parseAspNetForm(result.text),
  } satisfies SessionState
})

const fetchCaptcha = Effect.fn("goaF114FetchCaptcha")(function* (cookie: string) {
  return yield* siteGet(cookie, CAPTCHA_URL)
})

const fetchRorViewer = Effect.fn("goaF114FetchRorViewer")(function* (cookie: string) {
  const result = yield* siteGet(cookie, ROR_VIEW_URL)
  const document = extractVisualBytes(result.bytes)

  if (document) {
    return { document, html: "" }
  }

  if (isRorViewerError(result.text)) {
    return yield* new SiteError({
      message: "DSLR RoR viewer returned an error page. Session may have expired.",
    })
  }

  return { document: undefined, html: result.text }
})

const cascadeDropdowns = Effect.fn("goaF114CascadeDropdowns")(function* (
  input: LandRecordInput
) {
  const initial = yield* siteGet("")

  let state: SessionState = {
    cookie: initial.cookie,
    form: withRuralUrban(parseAspNetForm(initial.text)),
  }

  const values: FormFields = {
    [F.district]: input.district,
    [F.taluka]: input.taluka,
    [F.village]: input.village,
    [F.survey]: input.survey,
    [F.subdiv]: input.subdiv,
  }

  for (let i = 0; i < CASCADE_TARGETS.length; i += 1) {
    const eventTarget = CASCADE_TARGETS[i]
    const updates: FormFields = {}

    for (let j = 0; j <= i; j += 1) {
      updates[CASCADE_TARGETS[j]] = values[CASCADE_TARGETS[j]]
    }

    state = yield* postBack(state, eventTarget, updates)
  }

  return { state, values }
})

const submitLandRecordOnce = Effect.fn("goaF114SubmitOnce")(function* (
  sessionRef: Ref.Ref<SessionState>,
  captchaAttempts: Ref.Ref<number>,
  values: FormFields
) {
  yield* Ref.update(captchaAttempts, (n) => n + 1)

  const state = yield* Ref.get(sessionRef)
  const captcha = yield* fetchCaptcha(state.cookie)

  yield* Ref.update(sessionRef, (current) => ({
    ...current,
    cookie: captcha.cookie,
  }))

  const ocr = yield* Ocr
  const captchaText = yield* ocr.solve(toArrayBuffer(captcha.bytes), "image/gif")

  const submitBody = buildPostBody(
    state.form,
    {
      ...values,
      [F.captcha]: captchaText,
    },
    "",
    { name: F.viewBtn, value: "View Details" }
  )

  const submit = yield* sitePost(captcha.cookie, submitBody)

  yield* Ref.set(sessionRef, {
    cookie: submit.cookie,
    form: parseAspNetForm(submit.text),
  })

  const errorMessage = extractErrorMessage(submit.text)

  if (isCaptchaMessage(errorMessage)) {
    return yield* new CaptchaError({ message: errorMessage })
  }

  const document = extractVisualBytes(submit.bytes)
  const attempts = yield* Ref.get(captchaAttempts)

  if (document) {
    return { document, captchaAttempts: attempts } satisfies LandRecordResult
  }

  if (isRorPage(submit.url, submit.text)) {
    const ror = yield* fetchRorViewer(submit.cookie)

    if (ror.document) {
      return { document: ror.document, captchaAttempts: attempts } satisfies LandRecordResult
    }

    return {
      document: undefined,
      captchaAttempts: attempts,
      htmlPreview: stripHtmlToText(ror.html),
      extras: {
        rorPageUrl: ROR_PAGE_URL,
        rorViewUrl: ROR_VIEW_URL,
      },
    } satisfies LandRecordResult
  }

  if (errorMessage) {
    return yield* new SiteError({ message: errorMessage })
  }

  return yield* new SiteError({
    message:
      "Submit succeeded but no RoR PDF or viewer page was found. The site may have changed.",
  })
})

export const fetchLandRecordPdf = Effect.fn("fetchLandRecordPdf")(function* (
  input: LandRecordInput
): Effect.fn.Return<LandRecordResult, AppError, Ocr> {
  const cascaded = yield* cascadeDropdowns(input)
  const sessionRef = yield* Ref.make(cascaded.state)
  const captchaAttempts = yield* Ref.make(0)

  return yield* Effect.retry(
    submitLandRecordOnce(sessionRef, captchaAttempts, cascaded.values),
    { times: 2, while: Predicate.isTagged("CaptchaError") }
  ).pipe(
    Effect.catchTag("CaptchaError", (error) =>
      Effect.gen(function* () {
        const attempts = yield* Ref.get(captchaAttempts)

        return yield* new CaptchaError({
          message: `Captcha failed after ${attempts} attempts: ${error.message}`,
        })
      })
    )
  )
})
