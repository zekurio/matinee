import { t } from "./schema"

/*
 * Resume: where a player's stop leaves a file, by Jellyfin's rules
 * (ServerConfiguration's MinResumePct, MaxResumePct, and
 * MinResumeDurationSeconds). At the end of a play, a file stopped:
 *
 * - before `minPercent` of its runtime has nothing to resume;
 * - after `maxPercent`, or in its last second, is watched;
 * - shorter than `minDurationSeconds` is watched once past `minPercent`;
 * - anywhere else resumes where it stopped.
 *
 * A file whose runtime the server doesn't know resumes where it stopped
 * and is never watched by playing it.
 */
const Percent = t
  .number()
  .min(0, "Use a percentage from 0 to 100.")
  .max(100, "Use a percentage from 0 to 100.")

export const ResumeSettings = t
  .object({
    minPercent: Percent,
    maxPercent: Percent,
    minDurationSeconds: t
      .number()
      .int("Use whole seconds, 0 or more.")
      .min(0, "Use whole seconds, 0 or more."),
  })
  .refine((value) => value.minPercent < value.maxPercent, {
    path: ["maxPercent"],
    message: "The minimum must be below the maximum.",
  })
export type ResumeSettings = t.infer<typeof ResumeSettings>

/** Jellyfin's defaults. */
export const RESUME_DEFAULTS: ResumeSettings = {
  minPercent: 5,
  maxPercent: 90,
  minDurationSeconds: 300,
}
