import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/profiles"

export default {
  "profiles.kind.primary": "Hauptprofil",
  "profiles.kind.limited": "Eingeschränkt",

  "profiles.picker.title": "Wer schaut?",
  "profiles.picker.locked": "Gib die PIN ein, um weiterzuschauen",
  "profiles.picker.pick": "Als {name} schauen",
  "profiles.picker.pickLocked": "Als {name} schauen, mit PIN",
  "profiles.pin.title": "PIN für {name} eingeben",
  "profiles.pin.description": "Dieses Profil ist mit einer PIN gesperrt.",
  "profiles.pin.label": "PIN",
  "profiles.pin.unlock": "Entsperren",

  "profiles.menu.switch": "Profil wechseln",
  "profiles.menu.lock": "Profil sperren",

  "profiles.title": "Profile",
  "profiles.add": "Profil hinzufügen",
  "profiles.loadFailed": "Die Profile konnten nicht geladen werden: {reason}",
  "profiles.retry": "Erneut versuchen",
  "profiles.used": "{used} von {max} zusätzlichen Profilen in Verwendung",
  "profiles.noneAllowed":
    "Dieses Konto kann keine Profile hinzufügen. Ein Admin kann unter Benutzer oder Zugriff welche erlauben.",
  "profiles.row.primary": "Der eigene Zugriff des Kontos",
  "profiles.row.follows": "Gleicher Zugriff wie das Konto",
  "profiles.row.active": "In Verwendung",
  "profiles.row.pin": "Hat eine PIN",
  "profiles.edit": "{name} bearbeiten",
  "profiles.removeNamed": "{name} entfernen",
  "profiles.removeTitle": "{name} entfernen?",
  "profiles.removeDescription":
    "Fortschritt, Favoriten und Verlauf werden mit entfernt. Das lässt sich nicht rückgängig machen.",
  "profiles.remove": "Entfernen",
  "profiles.removed": "{name} entfernt",
  "profiles.removeFailed": "Das Profil konnte nicht entfernt werden",

  "profiles.dialog.newTitle": "Neues Profil",
  "profiles.dialog.editTitle": "{name} bearbeiten",
  "profiles.dialog.description":
    "Ein Profil hat eigenen Fortschritt, eigene Favoriten und Empfehlungen für eine Person im Konto.",
  "profiles.dialog.primaryDescription":
    "Das eigene Profil des Kontos. Es hat immer den vollen Zugriff des Kontos.",
  "profiles.dialog.profile": "Profil",
  "profiles.dialog.name": "Name",
  "profiles.dialog.namePlaceholder": "Alex",
  "profiles.dialog.primaryLimits":
    "Das Hauptprofil folgt dem Zugriff des Kontos und hat daher keine eigenen Einschränkungen.",
  "profiles.dialog.noPrimaryPin":
    "Das Hauptprofil hat keine PIN. Wer dieses Profil auf einem geteilten Gerät nutzt, kann also zum Hauptprofil mit vollem Zugriff wechseln. Gib dem Hauptprofil eine PIN, damit diese Einschränkungen bestehen bleiben.",
  "profiles.dialog.pictureFailed": "Das Bild konnte nicht geändert werden",
  "profiles.dialog.save": "Speichern",
  "profiles.dialog.create": "Profil erstellen",
  "profiles.pin.section": "PIN",
  "profiles.pin.sectionHint":
    "Eine PIN verhindert, dass andere auf einem geteilten Gerät zu diesem Profil wechseln.",
  "profiles.pin.isSet": "Dieses Profil hat eine PIN.",
  "profiles.pin.clear": "PIN entfernen",
  "profiles.pin.cleared": "PIN von {name} entfernt",
  "profiles.pin.new": "PIN",
  "profiles.pin.newHint": "4 bis 8 Ziffern. Leer lassen für keine PIN.",
  "profiles.pin.change": "Neue PIN",
  "profiles.pin.changeHint":
    "4 bis 8 Ziffern. Leer lassen, um die aktuelle PIN zu behalten.",

  "profiles.limits.hint": "Ein Profil bekommt nie mehr, als das Konto hat.",
  "profiles.limits.follow": "Wie das Konto",
  "profiles.limits.switchHint": "Aus enthält es diesem Profil vor.",
  "profiles.limits.parties": "Watch-Partys",
  "profiles.limits.noParties": "Keine Watch-Partys",
  "profiles.limits.parentalHint":
    "Zusätzlich zu den Regeln des Kontos. Die strengere Regel gilt.",
  "profiles.limits.parentalOwn": "Strengere Regeln",
  "profiles.limits.libraryCount": plural({
    one: "{count} Mediathek",
    other: "{count} Mediatheken",
  }),

  "profiles.admin.title": "Profile von {name}",
  "profiles.admin.description":
    "Richte Profile für dieses Konto ein oder entferne eine vergessene PIN. Eine PIN oder ein Bild kann nur das Konto selbst festlegen.",
} satisfies TranslationOf<typeof source>
