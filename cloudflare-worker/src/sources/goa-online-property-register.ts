import { Effect, Predicate, Ref } from "effect"

import { buildPostBody } from "../aspnet"
import { CaptchaError, SiteError } from "../errors"
import { type FormFields } from "../form"
import { fetchBytes } from "../http"
import {
  extractVisualBytes,
  fromBase64,
  isImageMime,
  sniffImageMime,
  type VisualBytes,
} from "../media"
import { toPngDocument, toPngDocumentsWithText } from "../render-document"
import {
  buildMapUrl,
  extractGoaOnlineError,
  extractHiddenInputValue,
  extractPanelInnerHtml,
  extractPanelPlanImages,
  type PanelPlanImage,
  searchSucceeded,
  stripHtmlToText,
} from "./goa-online-parse"
import {
  cascadeGoaOnlineDropdowns,
  dropdownValues,
  fetchGoaOnlineCaptcha,
  fetchGoaOnlinePreviewPdf,
  GOA_ONLINE_FIELDS,
  GOA_ONLINE_FORM_URL,
  goaOnlinePost,
  type GoaOnlineFieldName,
  type GoaOnlineSessionState,
  solveGoaOnlineCaptcha,
} from "./goa-online-session"
import type { FetchResult, LabeledVisualDocument } from "./types"

export { GOA_ONLINE_FORM_URL, GOA_ONLINE_REV31_URL } from "./goa-online-session"

export const GOA_ONLINE_PROPERTY_REGISTER_URL = GOA_ONLINE_FORM_URL

export type GoaOnlinePropertyRegisterInput = {
  taluka: string
  village: string
  survey: string
  subdiv: string
  registrationNo?: string
  wardNo?: string
  houseNo?: string
}

const captchaFailed = (message: string): boolean => {
  const lower = message.toLowerCase()

  return lower.includes("captcha") || lower.includes("code")
}

const dropdownInputOf = (
  input: GoaOnlinePropertyRegisterInput
): Record<GoaOnlineFieldName, string> => ({
  taluka: input.taluka,
  village: input.village,
  survey: input.survey,
  subdiv: input.subdiv,
})

const submitValuesOf = (
  input: GoaOnlinePropertyRegisterInput,
  captchaText: string
): FormFields => {
  const submitValues: FormFields = {
    ...dropdownValues(dropdownInputOf(input)),
    [GOA_ONLINE_FIELDS.captcha]: captchaText,
  }

  if (input.registrationNo) {
    submitValues[GOA_ONLINE_FIELDS.regNo] = input.registrationNo
  }

  if (input.wardNo) {
    submitValues[GOA_ONLINE_FIELDS.wardNo] = input.wardNo
  }

  if (input.houseNo) {
    submitValues[GOA_ONLINE_FIELDS.houseNo] = input.houseNo
  }

  return submitValues
}

const visualFromImageSrc = (src: string): VisualBytes | undefined => {
  const dataMatch = src.match(/^data:([^;]+);base64,(.+)$/i)

  if (dataMatch) {
    const bytes = fromBase64(dataMatch[2])
    const declared = dataMatch[1].toLowerCase()

    const copy = new Uint8Array(bytes.byteLength)
    copy.set(bytes)
    const buffer = copy.buffer

    if (isImageMime(declared)) {
      return { bytes: buffer, mimeType: declared }
    }

    const sniffed = sniffImageMime(bytes)

    if (sniffed) {
      return { bytes: buffer, mimeType: sniffed }
    }
  }

  return undefined
}

const fetchPanelPlanImage = Effect.fn("goaOnlineFetchPanelPlanImage")(function* (
  plan: PanelPlanImage,
  slug: string
) {
  const embedded = visualFromImageSrc(plan.src)

  if (embedded) {
    const document = yield* toPngDocument(
      embedded,
      `goa-property-register-${slug}-${plan.stem}`
    )

    return {
      label: plan.label,
      document,
    } satisfies LabeledVisualDocument
  }

  const result = yield* fetchBytes({
    method: "GET",
    url: plan.src,
    cookie: "",
    headers: {},
  })

  const visual = extractVisualBytes(result.bytes)

  if (!visual) {
    return undefined
  }

  const document = yield* toPngDocument(
    visual,
    `goa-property-register-${slug}-${plan.stem}`
  )

  return {
    label: plan.label,
    document,
  } satisfies LabeledVisualDocument
})

const fetchPlotMapImage = Effect.fn("goaOnlineFetchPlotMapImage")(function* (
  mapUrl: string,
  stem: string
) {
  const result = yield* fetchBytes({
    method: "GET",
    url: mapUrl,
    cookie: "",
    headers: {},
  })

  const visual = extractVisualBytes(result.bytes)

  if (!visual) {
    return undefined
  }

  return yield* toPngDocument(visual, stem)
})

const searchGoaOnlinePropertyRegister = Effect.fn(
  "searchGoaOnlinePropertyRegister"
)(function* (
  input: GoaOnlinePropertyRegisterInput,
  stateRef: Ref.Ref<GoaOnlineSessionState>,
  attemptRef: Ref.Ref<number>
) {
  yield* Ref.update(attemptRef, (n) => n + 1)

  const state = yield* Ref.get(stateRef)
  const captcha = yield* fetchGoaOnlineCaptcha(state.cookie, state.html)

  yield* Ref.update(stateRef, (current) => ({
    ...current,
    cookie: captcha.cookie,
  }))

  const captchaText = yield* solveGoaOnlineCaptcha(
    captcha.bytes,
    captcha.contentType
  )

  const submitBody = buildPostBody(
    state.form,
    submitValuesOf(input, captchaText),
    "",
    {
      name: GOA_ONLINE_FIELDS.searchBtn,
      value: "Search",
    }
  )

  const submitted = yield* goaOnlinePost(
    captcha.cookie,
    state.formUrl,
    submitBody,
    state.formUrl
  )

  yield* Ref.set(stateRef, submitted)

  if (searchSucceeded(submitted.html, submitted.form)) {
    return submitted
  }

  const error = extractGoaOnlineError(submitted.html)
  const attempts = yield* Ref.get(attemptRef)

  if (captchaFailed(error)) {
    return yield* new CaptchaError({
      message: `Captcha failed after ${attempts} attempts: ${error}`,
    })
  }

  if (error) {
    return yield* new SiteError({ message: error })
  }

  return yield* new CaptchaError({
    message:
      "Search did not return property register data. The parcel may not be digitised or Goa Online may be unstable.",
  })
})

export const fetchGoaOnlinePropertyRegister = Effect.fn(
  "fetchGoaOnlinePropertyRegister"
)(function* (input: GoaOnlinePropertyRegisterInput) {
  const stateRef = yield* Ref.make(
    yield* cascadeGoaOnlineDropdowns(dropdownInputOf(input))
  )

  const attemptRef = yield* Ref.make(0)

  const state = yield* Effect.retry(
    searchGoaOnlinePropertyRegister(input, stateRef, attemptRef),
    { times: 2, while: Predicate.isTagged("CaptchaError") }
  )

  const captchaAttempts = yield* Ref.get(attemptRef)

  const encRequestId =
    state.form[GOA_ONLINE_FIELDS.encRequestId] ||
    extractHiddenInputValue(state.html, "Main_hdnEncRequestId")

  const villRorId =
    state.form[GOA_ONLINE_FIELDS.villRorId] ||
    extractHiddenInputValue(state.html, "Main_hdnVillRorId")

  const surveyNo =
    state.form[GOA_ONLINE_FIELDS.hdnSurvey] ||
    extractHiddenInputValue(state.html, "Main_hdnSurveyNo")

  const subdivNo =
    state.form[GOA_ONLINE_FIELDS.hdnSubdiv] ||
    extractHiddenInputValue(state.html, "Main_hdnSubDivNo")

  const panelHtml = extractPanelInnerHtml(state.html, "Main_pnlAllPanels")
  const htmlPreview = stripHtmlToText(panelHtml)

  const slug = `${input.taluka}-${input.village}-${input.survey}-${input.subdiv}`
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .slice(0, 80)

  const mapUrl = buildMapUrl(villRorId, surveyNo, subdivNo)
  const panelPlans = extractPanelPlanImages(panelHtml)

  const previewTask = encRequestId
    ? fetchGoaOnlinePreviewPdf(state.cookie, encRequestId).pipe(
        Effect.flatMap((fetched) =>
          toPngDocumentsWithText(
            fetched.document,
            `goa-property-register-${slug}`
          )
        ),
        Effect.catch(() => Effect.succeed(undefined))
      )
    : Effect.succeed(undefined)

  const mapTask = mapUrl
    ? fetchPlotMapImage(mapUrl, `goa-plot-map-${slug}`).pipe(
        Effect.catch(() => Effect.succeed(undefined))
      )
    : Effect.succeed(undefined)

  const departmentPlanTasks = panelPlans.map((plan) =>
    fetchPanelPlanImage(plan, slug).pipe(
      Effect.catch(() => Effect.succeed(undefined))
    )
  )

  const [rendered, mapDocument, ...departmentPlanResults] = yield* Effect.all(
    [previewTask, mapTask, ...departmentPlanTasks],
    { concurrency: "unbounded" }
  )

  const departmentPlans = departmentPlanResults.filter(
    (plan): plan is LabeledVisualDocument => plan !== undefined
  )

  const extras: FormFields = {
    encRequestId,
    villRorId,
    surveyNo,
    subdivNo,
  }

  return {
    document: rendered?.documents[0] ?? null,
    documents: rendered?.documents,
    pageCount: rendered?.pageCount,
    renderedPages: rendered?.renderedPages,
    truncatedPages: rendered?.truncated,
    captchaAttempts,
    htmlPreview: htmlPreview || undefined,
    recordText: rendered?.recordText,
    mapUrl,
    mapDocument,
    departmentPlans: departmentPlans.length ? departmentPlans : undefined,
    extras,
  } satisfies FetchResult
})
