import { runRoute } from "@/server/http"
import { handleMedia } from "@/server/media-route"

export const GET = async (
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> => {
  const { id } = await context.params

  return runRoute(handleMedia(request, id))
}
