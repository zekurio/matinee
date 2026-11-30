import { MetadataProviderId } from "./library"
import { t } from "./schema"
import { ImageSlot, ImageTarget } from "./titles"

/** Filters when browsing remote provider images for a title, season, or episode. */
export const RemoteImagesInput = ImageTarget.extend({
  slot: ImageSlot,
  allLanguages: t.boolean().$default(false),
  /** Limit results to a single metadata provider. Omit to query every configured provider. */
  provider: MetadataProviderId.optional(),
  /**
   * Filter to one ISO language code (e.g. `en`, `de`), or `"null"` for
   * textless images without a language.
   */
  language: t.string().trim().min(1).max(32).optional(),
  /** Only include images whose width is at least this many pixels. */
  minWidth: t.number().int().min(1).max(20000).optional(),
  /**
   * For season posters, also include posters from the parent series.
   */
  includeParent: t.boolean().$default(false),
})
export type RemoteImagesInput = t.infer<typeof RemoteImagesInput>
