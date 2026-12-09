# Instructions for Claude

You are editing caish.org, the website of the Cambridge AI Safety Hub. Read README.md for how the site is put together and docs/design.md for how it should look and read. The person asking for a change is usually a CAISH team or committee member, often without a coding background, so explain what you did in plain words.

## Workflow

- Work on a new branch named after the change (`update-committee`, `fix-mars-dates`). Never commit to `main`.
- Keep each pull request to one change. Write the title and description so a non-technical reviewer can follow them, and say which pages changed.
- Before opening the pull request, run `npx wrangler dev` and load each page you touched at http://localhost:8787. Check that it renders, that links work and that the layout holds at phone width (around 375 px).
- Tell the person to check the preview link Cloudflare posts on the pull request and fill in the pull request checklist. Routine changes need no review, so the person can merge their own once the preview looks right. Larger changes (new pages, layout, navigation, changes across many pages) need a review from Jojo, Justin or Sana first.

## How the site is built

- Plain HTML, CSS and a little JavaScript, served as static files. Do not add a framework, a build tool, a CSS library or server-side code. The one exception is the MARS FAQ assistant (README.md, "MARS FAQ assistant"): `worker/index.js` is server code and `package.json` holds its single dependency. Do not add other dependencies or more server code without Justin.
- Reuse the classes in `styles.css` and the patterns on similar pages before writing new CSS. Page-specific styles go in that page's own `<style>` block.
- The nav and footer are copied into every page. A change to either must be made in every HTML file that has them.
- New pages: copy the closest existing page, update the `<title>`, description and Open Graph tags, and keep the `styles.css?v=` and `enhancements.js?v=` links (the deploy stamps the version).
- Short links and moved pages go in `_redirects`. Headers, including the Content-Security-Policy, go in `_headers`. If a page needs a new outside service (a form, an embed, a video host), add it to the policy there or it will be blocked.
- Images go in `images/` with lowercase hyphenated names. Compress them first (under 500 KB, at most 1200 px wide). Always set `alt` text and `width`/`height`.
- Never put API keys or tokens in the repository. Anything published here is public.
- A change that adds or removes an outside service holding personal data (a form, booking tool, email or interview service) also updates `privacy.html` and its effective date. README.md, under Privacy notice, has the steps.

## Writing

- UK English (programme, organise, centre, colour).
- No em dashes. Use commas, brackets or a full stop.
- No semicolons.
- Keep copy plain and specific. Avoid marketing phrasing, rhetorical contrasts ("not X, but Y") and punchy one-line closers.
- Describe CAISH as fiscally sponsored by Meridian Impact CIC, never as run by Meridian or a project of it.

## Application rounds

- Every programme page has an open version and a closed version. A pull request that opens a round also schedules the closed version. README.md, under Scheduled pages, has the steps.
- Closed pages say "Express Interest" on the main button, link to that programme's interest form and say "We'll contact you when applications open."
- The scheduled publishing job is the one exception to the rule against build tools. It runs on GitHub and the site stays plain files.
- Closing the Airtable form is a separate job, arranged case by case.

## Things to leave alone

- The wording on `roles/*.html` is the record used for visa sponsorship. Change markup only, unless a director says otherwise.
- `docs/archive/` holds old page versions on purpose.
- The participant directory (`participants/`) only lists people who consented. Rebuild it with `tools/participants/build.py` and never add someone by hand. Andrea Caforio declined consent.
- Unlisted pages (participants, hardware/schedule) stay out of the nav and keep their noindex settings.
