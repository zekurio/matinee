import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/account"

export default {
  "account.profile.title": "Profil",
  "account.picture.changeFailed": "Dein Bild konnte nicht geändert werden",
  "account.picture.change": "Bild ändern",
  "account.picture.upload": "Bild hochladen",
  "account.picture.useProvider": "Bild von {provider} verwenden",
  "account.picture.remove": "Bild entfernen",
  "account.picture.unreadable":
    "Das Bild konnte nicht gelesen werden. Versuch es mit einer anderen Datei.",
  "account.picture.noResize": "Dein Browser kann keine Bilder skalieren.",
  "account.picture.prepareFailed": "Das Bild konnte nicht vorbereitet werden.",
  "account.displayName.label": "Anzeigename",
  "account.displayName.saveFailed":
    "Dein Name konnte nicht gespeichert werden. {reason}",

  "account.sharing.failed":
    "Es konnte nicht geändert werden, was dein Profil zeigt",
  "account.sharing.favorites": "Meine Favoriten zeigen",
  "account.sharing.stats": "Meine Statistiken zeigen",

  "account.password.title": "Passwort",
  "account.password.set": "Passwort festlegen",
  "account.password.change": "Passwort ändern",
  "account.password.none": "Kein Passwort festgelegt.",
  "account.password.configured": "Passwort festgelegt",
  "account.password.configuredHint":
    "Meldet dich mit deinem Benutzernamen und Passwort an.",
  "account.password.disabledHint":
    "In deinem Konto gespeichert, aber Passwörter sind auf diesem Server ausgeschaltet.",
  "account.password.remove": "Passwort entfernen",
  "account.password.setTitle": "Passwort festlegen",
  "account.password.setDescription":
    "Damit kannst du dich mit deinem Benutzernamen in jedem Browser und auf jedem Gerät anmelden.",
  "account.password.changeTitle": "Passwort ändern",
  "account.password.changeDescription":
    "Beim Ändern deines Passworts werden deine anderen Sitzungen abgemeldet.",
  "account.password.current": "Aktuelles Passwort",
  "account.password.new": "Neues Passwort",
  "account.password.saved": "Passwort festgelegt",
  "account.password.changed": "Passwort geändert",
  "account.password.saveFailed": "Passwort konnte nicht gespeichert werden",
  "account.password.removeTitle": "Passwort entfernen?",
  "account.password.removeDescription":
    "Du kannst dich nicht mehr mit Passwort anmelden, bis du ein neues festlegst.",
  "account.password.removed": "Passwort entfernt",
  "account.password.removeFailed": "Passwort konnte nicht entfernt werden",

  "account.passkeys.title": "Passkeys",
  "account.passkeys.empty": "Noch keine Passkeys.",
  "account.passkeys.unnamed": "Passkey",
  "account.passkeys.synced": "Synchronisiert",
  "account.passkeys.used": "Zuletzt verwendet {time}",
  "account.passkeys.added": "Hinzugefügt am {date}",
  "account.passkeys.remove": "Passkey entfernen",
  "account.passkeys.removeNamed": "{name} entfernen",
  "account.passkeys.removeTitle": "{name} entfernen?",
  "account.passkeys.removeTitleUnnamed": "Diesen Passkey entfernen?",
  "account.passkeys.removeDescription":
    "Du kannst dich damit nicht mehr anmelden.",
  "account.passkeys.removed": "Passkey entfernt",
  "account.passkeys.removeFailed": "Passkey konnte nicht entfernt werden",
  "account.passkeys.add": "Passkey hinzufügen",
  "account.passkeys.addTitle": "Passkey hinzufügen",
  "account.passkeys.addDescription":
    "Dein Browser fragt dich nach einer Bestätigung.",
  "account.passkeys.name": "Name (optional)",
  "account.passkeys.namePlaceholder": "Arbeitslaptop",
  "account.passkeys.waiting": "Warte auf dein Gerät …",
  "account.passkeys.addSucceeded": "Passkey hinzugefügt",
  "account.passkeys.addFailed": "Passkey konnte nicht hinzugefügt werden",

  "account.oidc.link": "{provider} verknüpfen",
  "account.oidc.linked": "Verknüpft am {date}",
  "account.oidc.stale":
    "Mit einer früheren {provider}-Einrichtung verknüpft, darüber kannst du dich nicht anmelden. Verknüpfe es neu.",
  "account.oidc.unlink": "Trennen",
  "account.oidc.unlinked": "Verknüpfung mit {provider} getrennt",
  "account.oidc.unlinkFailed":
    "Verknüpfung mit {provider} konnte nicht getrennt werden",
  "account.oidc.none": "Kein {provider}-Konto verknüpft.",

  "account.sessions.title": "Sitzungen",
  "account.sessions.signOutOthers": "Andere Sitzungen abmelden",
  "account.sessions.loadFailed":
    "Deine Sitzungen konnten nicht geladen werden. {reason}",
  "account.sessions.signedOut": "{session} abgemeldet",
  "account.sessions.signOutFailed":
    "Diese Sitzung konnte nicht abgemeldet werden",
  "account.sessions.signedOutCount": plural({
    one: "{count} Sitzung abgemeldet",
    other: "{count} Sitzungen abgemeldet",
  }),
  "account.sessions.signOutOthersFailed":
    "Die anderen Sitzungen konnten nicht abgemeldet werden",
  "account.sessions.signOutTitle": "{session} abmelden?",
  "account.sessions.signOutTitleUnnamed": "Diese Sitzung abmelden?",
  "account.sessions.signOutDescription":
    "Sie muss sich erneut anmelden, um Matinee zu nutzen.",
  "account.sessions.signOut": "Abmelden",
  "account.sessions.signOutNamed": "{session} abmelden",
  "account.sessions.signOutOthersTitle": "Alle anderen Sitzungen abmelden?",
  "account.sessions.signOutOthersDescription":
    "Alle Browser und Apps außer diesem müssen sich erneut anmelden.",
  "account.sessions.signOutOthersConfirm": "Andere abmelden",
  "account.sessions.thisDevice": "Dieses Gerät",
  "account.sessions.pinned": "Bleibt bei {name}",
  "account.sessions.playbackOnly": "Nur Wiedergabe",
  "account.sessions.playbackOnlyHint":
    "Nur zum Schauen angemeldet. Es kann weder das Konto, seine Anmeldungen noch den Server ändern.",
  "account.sessions.signedIn": "Angemeldet am {date}",
  "account.sessions.activeNow": "Jetzt aktiv",
  "account.sessions.activeLastHour": "In der letzten Stunde aktiv",
  "account.sessions.active": "Aktiv {time}",

  "account.apiTokens.title": "API-Tokens",
  "account.apiTokens.empty": "Noch keine API-Tokens.",
  "account.apiTokens.notAllowed": "Dein Konto darf keine API-Tokens erstellen.",
  "account.apiTokens.loadFailed":
    "Deine API-Tokens konnten nicht geladen werden. {reason}",
  "account.apiTokens.create": "Token erstellen",
  "account.apiTokens.createTitle": "API-Token erstellen",
  "account.apiTokens.createDescription":
    "Benenne es nach dem, was es nutzen wird, und gib ihm nur, was das braucht.",
  "account.apiTokens.name": "Name",
  "account.apiTokens.namePlaceholder": "Hausautomation",
  "account.apiTokens.permissions": "Was es darf",
  "account.apiTokens.allPermissions": "Alle Berechtigungen",
  "account.apiTokens.allPermissionsHint":
    "Alles, was du in Matinee tun kannst, auch dieses Konto und seine Tokens ändern.",
  "account.apiTokens.permissionCount": plural({
    one: "{count} Berechtigung",
    other: "{count} Berechtigungen",
  }),
  "account.apiTokens.editNamed": "{name} ändern",
  "account.apiTokens.editTitle": "{name} ändern",
  "account.apiTokens.editDescription":
    "Das Token behält sein Geheimnis. Änderungen gelten ab seiner nächsten Anfrage.",
  "account.apiTokens.save": "Speichern",
  "account.apiTokens.saved": "{name} gespeichert",
  "account.apiTokens.saveFailed":
    "Das API-Token konnte nicht gespeichert werden",
  "account.apiTokens.createFailed":
    "Das API-Token konnte nicht erstellt werden",
  "account.apiTokens.secretTitle": "Token für {name} kopieren",
  "account.apiTokens.secretDescription":
    "Matinee zeigt es nur dieses eine Mal. Bewahre es dort auf, wo der Dienst seine Geheimnisse ablegt.",
  "account.apiTokens.secretLabel": "API-Token",
  "account.apiTokens.copy": "Kopieren",
  "account.apiTokens.copied": "Kopiert",
  "account.apiTokens.done": "Fertig",
  "account.apiTokens.neverUsed": "Nie verwendet",
  "account.apiTokens.usedNow": "Gerade verwendet",
  "account.apiTokens.used": "Verwendet {time}",
  "account.apiTokens.created": "Erstellt am {date}",
  "account.apiTokens.revoke": "Widerrufen",
  "account.apiTokens.revokeNamed": "{name} widerrufen",
  "account.apiTokens.revokeTitle": "{name} widerrufen?",
  "account.apiTokens.revokeDescription":
    "Der Dienst, der es nutzt, funktioniert mit Matinee erst wieder, wenn du ihm ein neues Token gibst.",
  "account.apiTokens.revoked": "{name} widerrufen",
  "account.apiTokens.revokeFailed":
    "Das API-Token konnte nicht widerrufen werden",

  "account.device.app": "{platform}-App",
  "account.device.browser": "Browser",

  "account.history.title": "Wiedergabeverlauf",
  "account.history.description":
    "Exportiere deinen Wiedergabeverlauf als JSON oder CSV oder importiere Einträge aus Matinee, Jellyfin oder Trakt.",
  "account.history.export": "Exportieren",
  "account.history.exportJson": "Als JSON exportieren",
  "account.history.exportCsv": "Als CSV exportieren",
  "account.history.exportSucceeded": plural({
    one: "{count} Eintrag als {format} exportiert",
    other: "{count} Einträge als {format} exportiert",
  }),
  "account.history.exportFailed":
    "Der Wiedergabeverlauf konnte nicht exportiert werden",
  "account.history.import": "Importieren",
  "account.history.importTitle": "Wiedergabeverlauf importieren",
  "account.history.importDescription":
    "Importiere Wiedergaben aus einem Matinee-Export (JSON/CSV), Jellyfin-Nutzerdaten (JSON) oder Trakt-Verlauf (JSON). Vorhandene Einträge werden übersprungen.",
  "account.history.formatLabel": "Format",
  "account.history.format.auto": "Automatisch erkennen",
  "account.history.format.matinee": "Matinee (JSON oder CSV)",
  "account.history.format.jellyfin": "Jellyfin JSON",
  "account.history.format.trakt": "Trakt JSON",
  "account.history.fileLabel": "Exportdatei",
  "account.history.chooseFile": "Datei auswählen",
  "account.history.noFile": "Keine Datei ausgewählt",
  "account.history.importAction": "Importieren",
  "account.history.importSucceeded": plural({
    one: "{count} Wiedergabe importiert",
    other: "{count} Wiedergaben importiert",
  }),
  "account.history.importFailed":
    "Der Wiedergabeverlauf konnte nicht importiert werden",
  "account.history.result.matched": "Zugeordnete Einträge",
  "account.history.result.imported": "Importierte Wiedergaben",
  "account.history.result.skipped": "Bereits vorhanden",
  "account.history.result.unmatched": "Nicht zugeordnet",
  "account.history.result.showUnmatched": plural({
    one: "{count} nicht zugeordneten Eintrag anzeigen",
    other: "{count} nicht zugeordnete Einträge anzeigen",
  }),

  "account.cancel": "Abbrechen",
} satisfies TranslationOf<typeof source>
