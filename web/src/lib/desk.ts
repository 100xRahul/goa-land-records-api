export type DeskProject = {
  id: string
  name: string
  createdAt: number
}

export type DeskChat = {
  id: string
  projectId: string
  title: string
  createdAt: number
  updatedAt: number
}

export type DeskSnapshot = {
  clerkName: string
  projects: DeskProject[]
  chats: DeskChat[]
}
