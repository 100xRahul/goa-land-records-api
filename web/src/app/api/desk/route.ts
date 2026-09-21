import { handleDeskSnapshot } from "@/server/handlers"
import { runRoute } from "@/server/http"

export const GET = async (request: Request): Promise<Response> =>
  runRoute(handleDeskSnapshot(request))
