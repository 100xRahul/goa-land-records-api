import { handleGetChat, handleMoveChat } from "@/server/handlers"
import { runRoute } from "@/server/http"

export const GET = async (
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> => {
  const { id } = await context.params

  return runRoute(handleGetChat(request, id))
}

export const PATCH = async (
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> => {
  const { id } = await context.params

  return runRoute(handleMoveChat(request, id))
}
