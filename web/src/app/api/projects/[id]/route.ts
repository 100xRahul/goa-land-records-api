import { handleRenameProject } from "@/server/handlers"
import { runRoute } from "@/server/http"

export const PATCH = async (
  request: Request,
  context: { params: Promise<{ id: string }> }
): Promise<Response> => {
  const { id } = await context.params

  return runRoute(handleRenameProject(request, id))
}
