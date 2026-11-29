import { plural, type TranslationOf } from "../../catalog"
import type source from "../en/oidc"

export default {
  "oidc.loadFailed":
    "Die Anmeldeeinstellungen konnten nicht geladen werden. {error}",
  "oidc.checkField": "Überprüfe {field}.",
  "oidc.checkFields": "Überprüfe die Felder.",
  "oidc.checkFieldIssue": "{check} {issue}",
  "oidc.field.displayName": "Anzeigename",
  "oidc.field.issuerUrl": "Issuer-URL",
  "oidc.field.clientId": "Client-ID",
  "oidc.field.scopes": "Scopes",
  "oidc.field.usernameClaim": "Benutzername-Claim",
  "oidc.field.nameClaim": "Anzeigename-Claim",
  "oidc.field.roleClaim": "Rollen-Claim",
  "oidc.field.clientSecret": "Client-Secret",
  "oidc.field.groupsClaim": "Gruppen-Claim",
  "oidc.field.adminGroups": "Admin-Gruppen",
  "oidc.field.allowedGroups": "Erlaubte Gruppen",
  "oidc.field.policyClaim": "Richtlinien-Claim",

  "oidc.passwords.title": "Passwörter",
  "oidc.passwords.onlyUsers": plural({
    one: "{count} Konto meldet sich nur mit Passwort an. Es kann sich erst wieder anmelden, wenn Passwörter wieder an sind.",
    other:
      "{count} Konten melden sich nur mit Passwort an. Sie können sich erst wieder anmelden, wenn Passwörter wieder an sind.",
  }),
  "oidc.passwords.allowSignUp": "Konten erstellen",
  "oidc.passwords.allowSignUpHint":
    "Alle, die diesen Server erreichen, können ein Konto mit Passwort erstellen. Solange das aus ist, braucht eine neue Person einen Einladungslink aus Einstellungen → Benutzer.",

  "oidc.passkeys.title": "Passkeys",
  "oidc.passkeys.onlyUsers": plural({
    one: "{count} Konto meldet sich nur mit Passkey an. Es kann sich erst wieder anmelden, wenn Passkeys wieder an sind.",
    other:
      "{count} Konten melden sich nur mit Passkey an. Sie können sich erst wieder anmelden, wenn Passkeys wieder an sind.",
  }),
  "oidc.passkeys.unlinked": plural({
    one: "{count} Konto ist nicht mit {provider} verknüpft und kann sich nicht anmelden, solange Passkeys aus sind. Solange es noch angemeldet ist, kann es {provider} unter Einstellungen → Konto verknüpfen.",
    other:
      "{count} Konten sind nicht mit {provider} verknüpft und können sich nicht anmelden, solange Passkeys aus sind. Solange sie noch angemeldet sind, können sie {provider} unter Einstellungen → Konto verknüpfen.",
  }),
  "oidc.passkeys.allowSignUp": "Konten erstellen",
  "oidc.passkeys.allowSignUpHint":
    "Alle, die diesen Server erreichen, können ein Konto mit Passkey erstellen. Solange das aus ist, braucht eine neue Person einen Einladungslink aus Einstellungen → Benutzer.",

  "oidc.title": "Single Sign-on",
  "oidc.enabled": "Aktiviert",
  "oidc.ssoOnly": plural({
    one: "{count} Konto meldet sich nur über {provider} an. Es kann sich erst wieder anmelden, wenn das wieder an ist.",
    other:
      "{count} Konten melden sich nur über {provider} an. Sie können sich erst wieder anmelden, wenn das wieder an ist.",
  }),
  "oidc.allowSignUp": "Konten erstellen",
  "oidc.autoRedirect": "Automatisch zum Anbieter weiterleiten",
  "oidc.autoRedirect.description":
    "Leitet Besucher von der Anmeldeseite direkt zum Anbieter weiter. Mit ?local=1 in der Anmelde-URL lässt sich weiterhin lokal anmelden.",
  "oidc.syncProfile": "Anzeigenamen vom Anbieter übernehmen",
  "oidc.syncProfile.description":
    "Aktualisiert den Anzeigenamen und das verknüpfte Anbieterkonto bei der Anmeldung und beim Hintergrundabgleich. Benutzernamen bleiben unverändert.",
  "oidc.rpInitiatedLogout": "Auch beim Anbieter abmelden",
  "oidc.rpInitiatedLogout.description":
    "Leitet beim Abmelden im Browser zum Abmelde-Endpunkt des Anbieters weiter, sofern dieser einen unterstützt.",
  "oidc.rpInitiatedLogout.noEndpoint":
    "Das Discovery-Dokument des Anbieters enthält keinen Abmelde-Endpunkt, daher beendet das Abmelden nur die Matinee-Sitzung.",
  "oidc.issuerUrl.override":
    "Überschreibt MATINEE_OIDC_ISSUER_URL. Eine Änderung trennt alle verknüpften Konten.",
  "oidc.issuerUrl.description":
    "Eine spätere Änderung trennt alle verknüpften Konten.",

  "oidc.clientSecret.saved": "Gespeichert. Tippe, um es zu ersetzen.",
  "oidc.clientSecret.fromEnvironment":
    "Gesetzt durch MATINEE_OIDC_CLIENT_SECRET",
  "oidc.clientSecret.none": "Keins",
  "oidc.clientSecret.useEnvironment": "Das Secret aus der Umgebung verwenden",
  "oidc.clientSecret.remove": "Das gespeicherte Secret entfernen",
  "oidc.clientSecret.keep": "Das gespeicherte Secret behalten",
  "oidc.clientSecret.environmentApplies":
    "Nach dem Speichern gilt das Secret aus der Umgebung.",
  "oidc.clientSecret.removed": "Das Secret wird beim Speichern entfernt.",

  "oidc.redirectUri": "Weiterleitungs-URI",
  "oidc.copy": "Kopieren",
  "oidc.copied": "Kopiert",

  "oidc.access.title": "Gruppen und Zugriff",
  "oidc.claim.off": "Aus",
  "oidc.groupsClaim.description":
    "Der Claim, der die Gruppen eines Kontos beim Anbieter auflistet. Bei jeder Anmeldung enthält eine Zugriffsgruppe die Konten aller Anbietergruppen, die in ihren Einstellungen stehen. Ein Konto ohne den Claim ist in keiner Anbietergruppe.",
  "oidc.adminGroups.placeholder": "Keine",
  "oidc.adminGroups.description":
    "Konten in einer dieser Anbietergruppen erhalten bei der Anmeldung, beim Abgleich und bei der Ersteinrichtung die Admin-Rolle.",
  "oidc.allowedGroups.placeholder": "Jeder angemeldete Benutzer",
  "oidc.allowedGroups.description":
    "Nur Konten aus einer dieser Anbietergruppen dürfen sich anmelden oder ein Konto erstellen. Leer erlaubt alle. Admin-Gruppen sind immer erlaubt.",
  "oidc.policyClaim.description":
    "Der Claim mit den Grenzen eines Kontos, ein Objekt mit beliebigen von libraries, maxBitrate, transcode, downloads und maxStreams. Bei jeder Anmeldung ersetzt er, was unter Benutzer für das Konto eingestellt ist.",
  "oidc.signOutRefused": "Konten abmelden, die der Anbieter ablehnt",
  "oidc.signOutRefused.description":
    "Beendet jede Sitzung und widerruft alle API-Tokens eines Kontos, sobald der Anbieter die Erneuerung ablehnt oder das Konto aus erlaubten Gruppen entfernt. Das erreicht nur Konten mit einem Refresh-Token, wofür es den Scope offline_access braucht.",
  "oidc.advanced": "Erweitert",
  "oidc.advanced.show": "Anzeigen",
  "oidc.advanced.hide": "Ausblenden",
  "oidc.scopes.description":
    "Durch Leerzeichen getrennt. Muss openid enthalten.",
} satisfies TranslationOf<typeof source>
