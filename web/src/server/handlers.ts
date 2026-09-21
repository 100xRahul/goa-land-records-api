import { Effect, Schema } from "effect"

import { Auth } from "./auth"
import { ValidationError } from "./errors"
import { jsonResponse } from "./http"
import { DeskStore } from "./store"

const SignInBody = Schema.Struct({
  passphrase: Schema.String,
  name: Schema.String,
})

const ProjectNameBody = Schema.Struct({
  name: Schema.String,
})

const CreateChatBody = Schema.Struct({
  projectId: Schema.String,
})

const MoveChatBody = Schema.Struct({
  projectId: Schema.String,
})

const decodeSignIn = Schema.decodeUnknownEffect(Schema.fromJsonString(SignInBody))

const decodeProjectName = Schema.decodeUnknownEffect(Schema.fromJsonString(ProjectNameBody))

const decodeCreateChat = Schema.decodeUnknownEffect(Schema.fromJsonString(CreateChatBody))

const decodeMoveChat = Schema.decodeUnknownEffect(Schema.fromJsonString(MoveChatBody))

const readBody = (request: Request) =>
  Effect.tryPromise({
    try: () => request.text(),
    catch: () => new ValidationError({ message: "Could not read the request body." }),
  })

export const handleSignIn = Effect.fn("handleSignIn")(function* (request: Request) {
  const auth = yield* Auth

  const body = yield* decodeSignIn(yield* readBody(request)).pipe(
    Effect.mapError(() => new ValidationError({ message: "Passphrase and clerk name are required." }))
  )

  const session = yield* auth.signIn(body.passphrase, body.name)
  const headers = new Headers()

  headers.append("Set-Cookie", auth.sessionCookie(session.token))

  return jsonResponse({ ok: true, clerkName: session.clerkName }, 200, headers)
})

export const handleSignOut = Effect.fn("handleSignOut")(function* (request: Request) {
  const auth = yield* Auth

  yield* auth.requireSession(request).pipe(Effect.catch(() => Effect.void))

  const headers = new Headers()

  headers.append("Set-Cookie", auth.clearSessionCookie())

  return jsonResponse({ ok: true }, 200, headers)
})

export const handleDeskSnapshot = Effect.fn("handleDeskSnapshot")(function* (request: Request) {
  const auth = yield* Auth
  const store = yield* DeskStore
  const session = yield* auth.requireSession(request)
  const projects = yield* store.listProjects()
  const chats = yield* store.listChats()

  return jsonResponse({
    clerkName: session.clerkName,
    projects: projects.map((project) => ({
      id: project.id,
      name: project.name,
      createdAt: project.createdAt,
    })),
    chats: chats.map((chat) => ({
      id: chat.id,
      projectId: chat.projectId,
      title: chat.title,
      createdAt: chat.createdAt,
      updatedAt: chat.updatedAt,
    })),
  })
})

export const handleCreateProject = Effect.fn("handleCreateProject")(function* (request: Request) {
  const auth = yield* Auth
  const store = yield* DeskStore

  yield* auth.requireSession(request)

  const body = yield* decodeProjectName(yield* readBody(request)).pipe(
    Effect.mapError(() => new ValidationError({ message: "Name the client folder." }))
  )

  const project = yield* store.createProject(body.name)

  return jsonResponse({
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
  })
})

export const handleRenameProject = Effect.fn("handleRenameProject")(function* (
  request: Request,
  projectId: string
) {
  const auth = yield* Auth
  const store = yield* DeskStore

  yield* auth.requireSession(request)

  const body = yield* decodeProjectName(yield* readBody(request)).pipe(
    Effect.mapError(() => new ValidationError({ message: "Name the client folder." }))
  )

  const project = yield* store.renameProject(projectId, body.name)

  return jsonResponse({
    id: project.id,
    name: project.name,
    createdAt: project.createdAt,
  })
})

export const handleCreateChat = Effect.fn("handleCreateChat")(function* (request: Request) {
  const auth = yield* Auth
  const store = yield* DeskStore

  yield* auth.requireSession(request)

  const body = yield* decodeCreateChat(yield* readBody(request)).pipe(
    Effect.mapError(() => new ValidationError({ message: "Pick a client folder for this chat." }))
  )

  const chat = yield* store.createChat(body.projectId)

  return jsonResponse({
    id: chat.id,
    projectId: chat.projectId,
    title: chat.title,
  })
})

export const handleMoveChat = Effect.fn("handleMoveChat")(function* (request: Request, chatId: string) {
  const auth = yield* Auth
  const store = yield* DeskStore

  yield* auth.requireSession(request)

  const body = yield* decodeMoveChat(yield* readBody(request)).pipe(
    Effect.mapError(() => new ValidationError({ message: "Pick a client folder." }))
  )

  const chat = yield* store.moveChat(chatId, body.projectId)

  return jsonResponse({
    id: chat.id,
    projectId: chat.projectId,
    title: chat.title,
  })
})

export const handleGetChat = Effect.fn("handleGetChat")(function* (request: Request, chatId: string) {
  const auth = yield* Auth
  const store = yield* DeskStore

  yield* auth.requireSession(request)

  const chat = yield* store.getChat(chatId)

  return jsonResponse({
    id: chat.id,
    projectId: chat.projectId,
    title: chat.title,
    messagesJson: chat.messagesJson,
  })
})
