// Wat OhMyDAW van je bewaart, in gewone taal. Klopt dit niet meer met wat de
// app opslaat (een nieuwe tabel, cookie of dienst van buiten), pas het hier aan.

import Link from "next/link";
import type { Metadata } from "next";
import { getLang } from "@/i18n/server";
import { Brand } from "@/components/Brand";

export const metadata: Metadata = { title: "Privacy · OhMyDAW" };

const UPDATED = "2026-11-30";
const CONTACT = "contact@ohmydaw.com";

const TEXT = {
  en: {
    title: "Privacy",
    updated: `Last updated ${UPDATED}.`,
    intro: "OhMyDAW is a free, open-source DAW made by Jasper Hartsuijker in the Netherlands. This page says what we keep about you and why. We keep as little as we can.",
    sections: [
      ["Your account", "Your email address, your name if you give one, and your password as a salted scrypt hash (never the password itself). If you sign in with Google or Discord, we keep which account that is (its id) and the email address it gives us. We use this only to sign you in."],
      ["Your layout", "With an account we also keep how you arranged the studio (which panels you show and where, and your accent color), so it follows you to other computers."],
      ["Shared workspaces", "If you share a workspace, we keep what you chose to share (layout, toolbar, track headers, view settings, and if you tick them your keyboard shortcuts and mouse modifiers), its name and description, and that it is yours. Never audio, projects or your email address. Others see it with your display name. If you vote, comment or report something, we keep that too, with your account. Your comments are plain text and others can read them. You can hide or delete what you shared and delete your comments; deleting your account removes all of it."],
      ["Without an account", "You don't need an account. Without one, your projects stay in OhMyDAW on this computer and we keep nothing about them."],
      ["Your projects", "With an account, your songs live on our server: titles, chords, tracks, regions, drum patterns, the mix and how you left the studio. Of your recordings we only keep the details (length, tempo, where they sit). The sound itself stays in your browser on the computer you recorded on and is never uploaded."],
      ["Your sample folders", "Folders you add under Files are read on your computer only. We never see their names or contents; a sample is copied into your project, on your computer, when you put it on a track."],
      ["Password resets", "When you ask for a new password we keep a hash of the link we mail you, for one hour, so it works once."],
      ["Cookies", "mm_session keeps you signed in (a random token; we store only a hash of it). mm_oauth lives ten minutes while you sign in with Google or Discord. No tracking, no advertising, no analytics cookies."],
      ["Who else sees it", "Nobody we sell or give it to. The server runs at Hetzner in Germany. Google or Discord only learn that you signed in to OhMyDAW if you choose that button. Emails we send (like a password reset) go out through Resend, from servers in Ireland."],
      ["Deleting", "You can delete everything yourself, any time: in the app, Setup > Delete my account. Your account, linked sign-ins, saved layout and every project in your account are gone right away, no email needed. Project folders and recordings on your own computer are yours: delete them like any other folder."],
      ["Questions", `Mail ${CONTACT}. You can also look at exactly what the app does: the source code is public.`],
    ],
    back: "Back to OhMyDAW",
    source: "Source code",
  },
  nl: {
    title: "Privacy",
    updated: `Bijgewerkt op ${UPDATED}.`,
    intro: "OhMyDAW is een gratis DAW met open broncode, gemaakt door Jasper Hartsuijker in Nederland. Hier staat wat we van je bewaren en waarom. Zo weinig mogelijk.",
    sections: [
      ["Je account", "Je e-mailadres, je naam als je die opgeeft, en je wachtwoord als scrypt-hash met zout (nooit het wachtwoord zelf). Log je in met Google of Discord, dan bewaren we welk account dat is (het id) en het e-mailadres dat we krijgen. Alleen om je in te laten loggen."],
      ["Je indeling", "Met een account bewaren we ook hoe je de studio hebt ingedeeld (welke panelen je toont en waar, en je accentkleur), zodat die meegaat naar andere computers."],
      ["Gedeelde workspaces", "Deel je een workspace, dan bewaren we wat je koos te delen (indeling, gereedschapsbalk, spoorkoppen, weergave, en als je ze aanvinkt je sneltoetsen en muis), de naam en uitleg, en dat hij van jou is. Nooit geluid, projecten of je e-mailadres. Anderen zien hem met je weergavenaam. Stem je, reageer je of meld je iets, dan bewaren we dat ook, bij je account. Reacties zijn platte tekst en anderen kunnen ze lezen. Wat je deelde kun je verbergen of weggooien en je reacties kun je weghalen; met je account verdwijnt alles."],
      ["Je projecten", "Je stukken staan op onze server: titels, akkoorden, sporen, regions, drumpatronen, de mix en hoe je de studio achterliet. Van je opnames bewaren we alleen de gegevens (lengte, tempo, waar ze staan). Het geluid zelf blijft in je browser op de computer waarop je opnam en gaat nooit naar ons."],
      ["Nieuw wachtwoord", "Vraag je een nieuw wachtwoord aan, dan bewaren we een hash van de link die we mailen, een uur lang, zodat hij één keer werkt."],
      ["Cookies", "mm_session houdt je ingelogd (een willekeurig token; wij bewaren alleen een hash). mm_oauth bestaat tien minuten terwijl je met Google of Discord inlogt. Geen volgen, geen reclame, geen analysecookies."],
      ["Wie het nog meer ziet", "Niemand aan wie we het verkopen of geven. De server draait bij Hetzner in Duitsland. Google of Discord weten alleen dat je bij OhMyDAW inlogde als je die knop kiest. Mails die we sturen (zoals een link voor een nieuw wachtwoord) gaan via Resend, vanaf servers in Ierland."],
      ["Weggooien", "Je kunt alles zelf verwijderen, wanneer je wil: in de app, Setup > Mijn account verwijderen. Je account, gekoppelde inlogs, bewaarde indeling en elk project in je account zijn meteen weg, zonder mail. Projectmappen en opnames op je eigen computer zijn van jou: gooi ze weg zoals elke andere map."],
      ["Vragen", `Mail ${CONTACT}. Je kunt ook precies nakijken wat de app doet: de broncode is openbaar.`],
    ],
    back: "Terug naar OhMyDAW",
    source: "Broncode",
  },
};

export default async function PrivacyPage() {
  const t = TEXT[await getLang()] ?? TEXT.en;
  return (
    <div className="site">
      <header className="top">
        <Link href="/" className="brand"><Brand className="brand-in" /></Link>
      </header>
      <main className="wrap legal">
        <h1>{t.title}</h1>
        <p className="upd">{t.updated}</p>
        <p>{t.intro}</p>
        {t.sections.map(([h, body]) => (
          <section key={h}>
            <h2>{h}</h2>
            <p>{body}</p>
          </section>
        ))}
        <p className="links">
          <Link href="/">{t.back}</Link> · <a href="https://github.com/FROMJASP/ohmydaw">{t.source}</a>
        </p>
      </main>
    </div>
  );
}
