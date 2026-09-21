import { DeskShell } from "@/components/desk/desk-shell"

export default async function ChatPage({
  params,
}: {
  params: Promise<{ chatId: string }>
}) {
  const { chatId } = await params

  return <DeskShell chatId={chatId} />
}
