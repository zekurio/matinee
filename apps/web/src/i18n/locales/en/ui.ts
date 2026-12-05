import { defineMessages } from "../../catalog"

export default defineMessages("ui", {
  // Text the kit's components show, handed over by lib/ui-text.ts.
  "ui.close": "Close",
  "ui.cancel": "Cancel",
  "ui.loading": "Loading",
  "ui.notifications": "Notifications",
  "ui.closeToast": "Close notification",
  "ui.pickColor": "Pick a color for {label}",
  "ui.colorArea": "{label} saturation and brightness",
  "ui.colorValue": "{saturation}% saturation, {brightness}% brightness",
  "ui.colorHue": "{label} hue",
  // A chip's remove button, for the value it holds.
  "ui.remove": "Remove {label}",
  // The calendar.
  "ui.previousMonth": "Go to the previous month",
  "ui.nextMonth": "Go to the next month",
  "ui.today": "Today, {date}",
  "ui.selected": "{date}, selected",
})
