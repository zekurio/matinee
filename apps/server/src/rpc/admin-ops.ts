import { recentLogs } from "../log"
import { storageOverview } from "../ops/storage"
import { authed } from "./base"

export const adminOps = {
  storage: authed.admin.ops.storage.handler(() => storageOverview()),

  logs: authed.admin.ops.logs.handler(({ input }) => recentLogs(input)),
}
