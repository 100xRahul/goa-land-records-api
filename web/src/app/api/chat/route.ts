import { handleChat } from "@/server/chat"
import { runRoute } from "@/server/http"

export const maxDuration = 300

export const POST = async (request: Request): Promise<Response> => runRoute(handleChat(request))
