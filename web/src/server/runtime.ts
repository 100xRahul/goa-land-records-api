import { Layer } from "effect"

import { Auth } from "./auth"
import { AppConfig } from "./config"
import { Media } from "./media"
import { Sqlite } from "./sqlite"
import { DeskStore } from "./store"

const sqlite = Sqlite.layer

const config = AppConfig.layer

export const webLayer = Layer.mergeAll(
  config,
  sqlite,
  Auth.layer.pipe(Layer.provide(Layer.mergeAll(config, sqlite))),
  Media.layer.pipe(Layer.provide(sqlite)),
  DeskStore.layer.pipe(Layer.provide(sqlite))
)
