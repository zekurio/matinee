import { defineMessages, plural } from "../../catalog"

export default defineMessages("downloads", {
  // download-dialog.tsx and download-form.tsx: saving a file to watch
  // offline. {name} is the movie or episode.
  "downloads.menuItem": "Download",
  // A download dialog for an account that may no longer download.
  "downloads.off.title": "Downloads are off",
  "downloads.off.description":
    "Your account can't download. Ask whoever runs this server if you need to.",
  "downloads.off.done": "Close",
  "downloads.title": "Download {name}",
  "downloads.description": "Choose a quality to download.",
  "downloads.quality": "Quality",
  "downloads.original": "Original",
  // {format} is the container, like MKV, and {size} the file's size.
  "downloads.original.description": "{format} · {size}",
  // {resolution} like 1080p, {bitrate} like 6 Mbps.
  "downloads.preset": "{resolution} · {bitrate}",
  "downloads.loadingOptions": "Checking smaller sizes…",

  "downloads.subtitles": "Subtitle files",
  "downloads.subtitles.description":
    "Files next to the video, not in it. Save the ones you want.",
  // {track} is the track's name, for screen readers.
  "downloads.subtitles.save": "Save {track}",

  "downloads.estimate": "About {size}",
  "downloads.estimateToneMapped": "About {size} · HDR converted to SDR",
  "downloads.submit": "Download",
  "downloads.submitWithSize": "Download · {size}",
  "downloads.started": "Download started",
  "downloads.started.description":
    "It's converted as it downloads, so this can take a while.",

  // The same dialog for every file of a show or season. {name} is the
  // show or season.
  "downloads.all.description":
    "Saves each original file, with every track. For a smaller version, download an episode on its own.",
  "downloads.all.files": plural({
    one: "{count} file",
    other: "{count} files",
  }),
  "downloads.all.browser":
    "Your browser may ask whether this site can download several files.",
  "downloads.all.loadFailed": "Couldn't list the files. {error}",
  "downloads.all.empty": "There are no files to download.",
  "downloads.all.started": plural({
    one: "Downloading {count} file",
    other: "Downloading {count} files",
  }),
  "downloads.all.started.description":
    "Keep this page open until your browser has started them all.",
})
