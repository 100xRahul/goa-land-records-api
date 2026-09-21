import { handleSignIn, handleSignOut } from "@/server/handlers"
import { runRoute } from "@/server/http"

export const POST = async (request: Request): Promise<Response> => runRoute(handleSignIn(request))

export const DELETE = async (request: Request): Promise<Response> => runRoute(handleSignOut(request))
