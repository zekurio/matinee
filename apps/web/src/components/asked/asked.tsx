import type { RequestItem } from "@matinee/contracts"
import type { t } from "@matinee/contracts/schema"

export type AskedItem = t.infer<typeof RequestItem>
