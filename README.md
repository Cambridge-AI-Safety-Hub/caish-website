# caish.org

This is the website of the Cambridge AI Safety Hub (CAISH). It is plain HTML and CSS with no framework and no server code, so every page is one file you can open and edit. Cloudflare publishes it automatically whenever `main` changes.

## Who looks after it

- Maintainer: Justin Dollman. Owns the site, its design and any larger change or overhaul. Reviews pull requests, keeps this README current.
- Editors: Sana and Jojo. Make routine changes (dates, people, programme details, fixes) through pull requests.
- Backup: _to be decided_. Merges urgent fixes when Justin is away.
- Design: see [docs/design.md](docs/design.md) for how the site should look and read.

Anyone in CAISH can suggest a change by opening a pull request or asking an editor. Changes go live only when they are merged into `main`.

## Making a change

Every change goes through a pull request, and `main` only accepts a pull request once its Cloudflare preview has built.

1. Make the change on a new branch. The simplest way is on github.com: open the file, click the pencil icon, edit, and choose "Create a new branch and start a pull request".
2. Fill in the short checklist that appears in the pull request. Cloudflare builds a preview of the change and posts the link on the pull request.
3. Check the preview on your phone and laptop.
4. Merge it once the preview looks right. Routine changes need no review, so an editor can merge their own. Larger changes (new pages, layout or navigation changes, anything across many pages) need a review from Jojo, Justin or Sana first. caish.org updates within a minute or two of the merge.

Claude can help with bigger edits if you want it to, but it is optional:

- On the web: go to [claude.ai/code](https://claude.ai/code), connect GitHub, pick this repository and describe the change. It follows [CLAUDE.md](CLAUDE.md) and opens a pull request, which then goes through steps 2 to 4 like any other.
- On a laptop: clone the repository, run `claude` in the folder and ask it to open a pull request. `npx wrangler dev` serves the site at http://localhost:8787 for checking before you push.

## What is where

| Path | What it is |
|---|---|
| `*.html` at the top level | One file per page. `about.html` is served at caish.org/about. |
| `styles.css` | Shared styles used by almost every page. Many pages also have their own `<style>` block at the top. |
| `fellowship.css`, `desk.css` | Extra styles for those two pages. |
| `enhancements.js` | Small visual touches shared by all pages (mobile menu, fade-ins, link underlines). |
| `sw.js` | Service worker that makes repeat visits load faster. |
| `images/` | All photos and logos. |
| `videos/` | The HAP 2026 film shown on /hardware. Cloudflare serves files up to 25 MB, so compress a new video below that before adding it. |
| `hardware/schedule/` | HAP 2026 week schedule (unlisted). |
| `participants/` | HAP 2026 participant directory (unlisted, built by `tools/participants/`). |
| `roles/` | Job descriptions linked from /hiring. |
| `data/fellows.json` | Certificate records shown at caish.org/verify/&lt;ID&gt;. |
| `_redirects` | Short links and old addresses (/talk, /eoi, /hdwsa, /careers and so on). |
| `_headers` | Security and caching headers. |
| `wrangler.jsonc` | Cloudflare settings. |
| `cache-bust.sh` | Runs on every deploy and stamps CSS and JS links with a version so browsers fetch new files. |
| `tools/` | Scripts that are run by hand, never published. |
| `docs/` | Notes for maintainers, never published. `docs/archive/` keeps old versions of pages that matter (such as the July 2026 operations job advert). |

The navigation bar and footer are copied into every page. To add a menu item, change it in each page (Claude can do this in one go).

### Pages

- Main: home (`index`, whose sign-up form sends people to the soc-ai-safety Sympa list), about, hiring, privacy, terms.
- Programmes: fellowship, policy, desk, mars, research (MARS publications), hardware (HAP).
- Offline: the AI Workload Verification Course, taken down in October 2026. /course/verification redirects to /hardware. The full course is kept at the git tag `verification-course-archive` (`git checkout verification-course-archive -- course/verification` brings it back).
- Unlisted: apply (Fellowship or Desk chooser, shared directly), course (HAP 2026 pre-work), feedback, hardware/schedule, participants, verify.
- Small forwarding pages: alignmentfellowship, mail (Sympa sign-up page for soc-ai-safety), mars-apply, hardware-eoi, mentor.

## Common tasks

- Text: find the page file and edit the words. Search the repository for a phrase if you are unsure which file it is in.
- People: put the photo in `images/` with a lowercase, hyphenated name (`jane-doe.jpg`), under 500 KB and at most 1200 px wide. Copy an existing person's card in the page and change it.
- Certificates: add an entry to `data/fellows.json` following the existing ones. The certificate link is caish.org/verify/&lt;ID&gt;.
- Links: caish.org/talk points at the current term's opening talk. Change the `/talk` line in `_redirects` each term. /events, /hdwsa, /social and /lunch all go to the CAISH Luma calendar.
- HAP: the next-edition checklist is in a comment at the top of `hardware.html`.
- Videos: put the file in `videos/` (under 25 MB) and link it as `/videos/<name>.mp4`. Anything longer goes on YouTube or LinkedIn and gets linked or embedded.
- Participants: `AIRTABLE_TOKEN=... python3 tools/participants/build.py` rebuilds the directory from Airtable. It only includes people who gave website consent. Andrea Caforio declined, so never add him by hand.
- Roles: the wording on `roles/*.html` is the public record for visa sponsorship. Change markup if needed, but leave the words alone unless a director says otherwise.

## Scheduled pages

Pages can go live at a set time without anyone being online. Use this for application rounds, where every programme page has an open version and a closed version.

1. Save the full version of the page in `scheduled/`, named after the page and round (`scheduled/fellowship-lent-2027-closed.html`).
2. Add it to `scheduled/schedule.json`, with the time including its UK offset (`+00:00` in winter, `+01:00` in summer):

   ```json
   [
     {
       "at": "2027-01-24T12:00:00+00:00",
       "page": "fellowship.html",
       "source": "scheduled/fellowship-lent-2027-closed.html"
     }
   ]
   ```

3. Merge as usual. A GitHub job checks every 15 minutes and copies anything due over the live page. Cloudflare then publishes it, so a change can land up to about 30 minutes late, or later if GitHub is busy.

Things to know:

- A scheduled page replaces the whole live page, so an edit made to the live page after you wrote the scheduled copy is lost unless you make it in both. This includes nav and footer changes. `python3 tools/scheduled/publish.py --check` lists any at risk.
- The `scheduled/` folder is not served on caish.org, but the repository is public, so anyone can read it on GitHub.
- The job pushes to `main` with the `SCHEDULE_PUSH_TOKEN` repository secret, a fine-grained token from the cambridgeaisafetyhub account with Contents read and write on this repository. If it expires, scheduled pages stop publishing and the job fails.
- Closing an Airtable form is separate and arranged case by case.

## Privacy notice

`privacy.html` is the CAISH privacy notice. Meridian Impact CIC is the data controller. Section 4 lists every outside service that holds personal data for CAISH, and section 2 names some of them again.

Update it in the same pull request as the change that makes it out of date:

- Services: CAISH starts or stops using a tool that holds people's data (forms, email, scheduling, interviews, AI tools). Add or remove it in section 4 and wherever section 2 names it.
- Retention: how long CAISH keeps something changes. Update section 5.
- Purposes: CAISH wants to use people's data for something new. Section 9 promises to tell people directly before that happens, so Justin reviews it and the people affected hear first.

Then set the effective date at the top to the day it merges and move the old date to "Previous version". Git keeps every earlier version (`git log -p privacy.html`).

The CAISH systems and access doc lists every account CAISH holds. Whenever an account is opened or closed there, check whether section 4 needs the same change.

## Hosting

- Cloudflare: the site is a Worker called `caish-website` on the CAISH Cloudflare account (login ops@caish.org, in the Core vault in 1Password). Cloudflare also holds the caish.org domain and DNS.
- Deploys: Cloudflare watches this repository. A merge to `main` builds and publishes the site. Every other branch gets a preview link. The build runs `bash cache-bust.sh`, then `npx wrangler deploy` on `main` and `npx wrangler preview` on other branches. The preview command needs the `previews` block in `wrangler.jsonc`, so leave it in place even though it is empty.
- Secrets: only those of the MARS FAQ assistant, listed in the next section. They are stored in Cloudflare (Worker settings, Variables and Secrets), never in this repository.

Which person owns which account is recorded in the CAISH systems and access doc.

## MARS FAQ assistant

`/mars-ask` is an unlisted page where MARS mentors and fellows ask questions and an AI model (Claude) answers from the MARS FAQ. It is the one part of the site with server code.

- Who can use it: people with a password. Mentors and fellows have separate passwords. The password decides which FAQ the assistant reads and which model answers (Sonnet for mentors, Haiku for fellows). A link of the form `caish.org/mars-ask#p=PASSWORD` signs the visitor in without typing.
- What it answers from: a copy of the mentor or fellow FAQ Google Doc, held in Cloudflare (a KV store called `FAQ`). It has no tools and cannot search the web. An edit to the Google Doc reaches the assistant only when someone runs `bash tools/faq-bot/publish-faq.sh mentor --live` (or `fellow`).
- Limits: six questions per conversation, ten requests a minute per visitor, and a monthly spend limit set on the API key in the Claude Console.
- What is saved: every question and answer goes to the Airtable base "MARS FAQ assistant" (table `Questions`). When a visitor ticks "This didn't answer my question", a second row is added with `kind` = flag and their email if they gave one. Someone should answer those.
- The code: `worker/index.js` (server), `mars-ask.html` and `mars-ask/` (page), `tools/faq-bot/` (local testing and the publish script). `package.json` exists only for the server code's one dependency, the Anthropic SDK.
- Testing on your computer: `npm install` once, then `bash tools/faq-bot/dev.sh` and open http://localhost:8787/mars-ask. This uses a fake model, so it costs nothing. Test passwords are in `.dev.vars`.

Settings held in Cloudflare:

| Name | What it is |
|---|---|
| `ANTHROPIC_API_KEY` | Key for the Claude API. Created in the Claude Console (organisation CAISH). Check its expiry date. |
| `FAQ_PASSWORDS_MENTOR`, `FAQ_PASSWORDS_FELLOW` | Comma-separated passwords. Change them for each MARS round. |
| `FAQ_STATE_SECRET` | A long random string that signs conversations so they cannot be tampered with. Changing it ends conversations in progress. |
| `AIRTABLE_TOKEN` | Airtable token that can only add rows to the "MARS FAQ assistant" base. |

If the assistant stops answering, look at the Worker's logs in Cloudflare. Every failure writes a line starting `faq:` that says what went wrong (key rejected, no credit, Airtable down, FAQ text missing).

## Known issues

- `images/og-image.png` (the link-preview image for 12 pages) does not exist, so those pages show no image when shared.
- About 130 images in `images/` are no longer used by any page.
- verify.html says "Alignment Fellowship Certificate" in its title even for HAP certificates.
