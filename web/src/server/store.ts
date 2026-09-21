import { generateId } from "ai"
import { Context, Effect, Layer, Schema } from "effect"

import { NotFoundError, StoreError, ValidationError } from "./errors"
import { Sqlite } from "./sqlite"

const ProjectRow = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  created_at: Schema.Number,
})

const ChatRow = Schema.Struct({
  id: Schema.String,
  project_id: Schema.String,
  title: Schema.String,
  messages_json: Schema.String,
  created_at: Schema.Number,
  updated_at: Schema.Number,
})

const decodeProject = Schema.decodeUnknownEffect(ProjectRow)

const decodeChat = Schema.decodeUnknownEffect(ChatRow)

const decodeProjects = Schema.decodeUnknownEffect(Schema.Array(ProjectRow))

const decodeChats = Schema.decodeUnknownEffect(Schema.Array(ChatRow))

const CHAT_ID = /^[A-Za-z0-9_-]+$/

export const requireChatId = (chatId: string): Effect.Effect<string, ValidationError> => {
  if (!CHAT_ID.test(chatId)) {
    return Effect.fail(new ValidationError({ message: "That chat id is not valid." }))
  }

  return Effect.succeed(chatId)
}

export type Project = {
  readonly id: string
  readonly name: string
  readonly createdAt: number
}

export type ChatSummary = {
  readonly id: string
  readonly projectId: string
  readonly title: string
  readonly createdAt: number
  readonly updatedAt: number
}

export type ChatRecord = ChatSummary & {
  readonly messagesJson: string
}

const toProject = (row: typeof ProjectRow.Type): Project => ({
  id: row.id,
  name: row.name,
  createdAt: row.created_at,
})

const toChatSummary = (row: typeof ChatRow.Type): ChatSummary => ({
  id: row.id,
  projectId: row.project_id,
  title: row.title,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
})

const toChatRecord = (row: typeof ChatRow.Type): ChatRecord => ({
  ...toChatSummary(row),
  messagesJson: row.messages_json,
})

const storeFail = (message: string) => (cause: StoreError["cause"]) =>
  new StoreError({ message, cause })

export class DeskStore extends Context.Service<
  DeskStore,
  {
    readonly listProjects: () => Effect.Effect<ReadonlyArray<Project>, StoreError>
    readonly createProject: (name: string) => Effect.Effect<Project, ValidationError | StoreError>
    readonly renameProject: (
      projectId: string,
      name: string
    ) => Effect.Effect<Project, NotFoundError | ValidationError | StoreError>
    readonly listChats: () => Effect.Effect<ReadonlyArray<ChatSummary>, StoreError>
    readonly createChat: (
      projectId: string
    ) => Effect.Effect<ChatRecord, NotFoundError | StoreError>
    readonly getChat: (chatId: string) => Effect.Effect<ChatRecord, NotFoundError | StoreError>
    readonly saveMessages: (
      chatId: string,
      messagesJson: string,
      title: string
    ) => Effect.Effect<void, NotFoundError | StoreError>
    readonly moveChat: (
      chatId: string,
      projectId: string
    ) => Effect.Effect<ChatSummary, NotFoundError | StoreError>
  }
>()("DeskStore") {
  static readonly layer = Layer.effect(
    DeskStore,
    Effect.gen(function* () {
      const sqlite = yield* Sqlite

      const loadProject = (projectId: string) =>
        Effect.gen(function* () {
          const row = sqlite.db
            .prepare("SELECT id, name, created_at FROM projects WHERE id = ?")
            .get(projectId)

          if (row === undefined) {
            return yield* Effect.fail(new NotFoundError({ message: "That client folder was not found." }))
          }

          const decoded = yield* decodeProject(row).pipe(
            Effect.mapError(storeFail("Could not read that client folder."))
          )

          return toProject(decoded)
        })

      const loadChat = (chatId: string) =>
        Effect.gen(function* () {
          const row = sqlite.db
            .prepare(
              "SELECT id, project_id, title, messages_json, created_at, updated_at FROM chats WHERE id = ?"
            )
            .get(chatId)

          if (row === undefined) {
            return yield* Effect.fail(new NotFoundError({ message: "That chat was not found." }))
          }

          const decoded = yield* decodeChat(row).pipe(
            Effect.mapError(storeFail("Could not read that chat."))
          )

          return toChatRecord(decoded)
        })

      return DeskStore.of({
        listProjects: () =>
          Effect.gen(function* () {
            const rows = sqlite.db
              .prepare("SELECT id, name, created_at FROM projects ORDER BY created_at DESC")
              .all()

            const decoded = yield* decodeProjects(rows).pipe(
              Effect.mapError(storeFail("Could not list client folders."))
            )

            return decoded.map(toProject)
          }),
        createProject: (name) =>
          Effect.gen(function* () {
            const trimmed = name.trim()

            if (trimmed.length === 0) {
              return yield* Effect.fail(
                new ValidationError({ message: "Name the client folder before saving it." })
              )
            }

            const id = generateId()
            const createdAt = Date.now()

            yield* Effect.try({
              try: () =>
                sqlite.db
                  .prepare("INSERT INTO projects (id, name, created_at) VALUES (?, ?, ?)")
                  .run(id, trimmed, createdAt),
              catch: storeFail("Could not create that client folder."),
            })

            return { id, name: trimmed, createdAt }
          }),
        renameProject: (projectId, name) =>
          Effect.gen(function* () {
            const trimmed = name.trim()

            if (trimmed.length === 0) {
              return yield* Effect.fail(
                new ValidationError({ message: "Client folders need a name." })
              )
            }

            const project = yield* loadProject(projectId)

            yield* Effect.try({
              try: () =>
                sqlite.db.prepare("UPDATE projects SET name = ? WHERE id = ?").run(trimmed, projectId),
              catch: storeFail("Could not rename that client folder."),
            })

            return { id: projectId, name: trimmed, createdAt: project.createdAt }
          }),
        listChats: () =>
          Effect.gen(function* () {
            const rows = sqlite.db
              .prepare(
                "SELECT id, project_id, title, messages_json, created_at, updated_at FROM chats ORDER BY updated_at DESC"
              )
              .all()

            const decoded = yield* decodeChats(rows).pipe(
              Effect.mapError(storeFail("Could not list chats."))
            )

            return decoded.map(toChatSummary)
          }),
        createChat: (projectId) =>
          Effect.gen(function* () {
            yield* loadProject(projectId)

            const id = generateId()
            const now = Date.now()

            yield* Effect.try({
              try: () =>
                sqlite.db
                  .prepare(
                    "INSERT INTO chats (id, project_id, title, messages_json, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)"
                  )
                  .run(id, projectId, "New lookup", "[]", now, now),
              catch: storeFail("Could not start that chat."),
            })

            return {
              id,
              projectId,
              title: "New lookup",
              messagesJson: "[]",
              createdAt: now,
              updatedAt: now,
            }
          }),
        getChat: loadChat,
        saveMessages: (chatId, messagesJson, title) =>
          Effect.gen(function* () {
            yield* loadChat(chatId)
            yield* Effect.try({
              try: () =>
                sqlite.db
                  .prepare("UPDATE chats SET messages_json = ?, title = ?, updated_at = ? WHERE id = ?")
                  .run(messagesJson, title, Date.now(), chatId),
              catch: storeFail("Could not save that chat."),
            })
          }),
        moveChat: (chatId, projectId) =>
          Effect.gen(function* () {
            const chat = yield* loadChat(chatId)

            yield* loadProject(projectId)
            yield* Effect.try({
              try: () =>
                sqlite.db
                  .prepare("UPDATE chats SET project_id = ?, updated_at = ? WHERE id = ?")
                  .run(projectId, Date.now(), chatId),
              catch: storeFail("Could not move that chat."),
            })

            return {
              id: chat.id,
              projectId,
              title: chat.title,
              createdAt: chat.createdAt,
              updatedAt: Date.now(),
            }
          }),
      })
    })
  )
}
