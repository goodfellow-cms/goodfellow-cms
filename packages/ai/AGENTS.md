# AI Assistant (`@goodfellow-cms/ai`)

Package guidance for `@goodfellow-cms/ai`. See [AGENTS.md](../../AGENTS.md) for repo-wide rules.

## AI assistant

- **Split:** `@goodfellow-cms/ai` builds requests, checks answers, and talks to AI services, with no React. The panel
  itself is in the admin panel's page (`ai-panel.tsx`), beside the editor's frame, never in it, so blocks never see
  editors' keys: it reads what's edited from the frame's `editor.state` and changes it with `editor.apply`
  (`EditorChange`), with its text in the string table.
- **Reports:** after putting an answer in, the panel says how many settings changed, blocks it put in and what it left
  out (`ai-report.ts`: `countBlocks()`, `valuesReport()`, `ApplyReport`; a value that changed nothing is left out unless
  `toValues()`, cleaning it on its own, gives what the field already held, so the report follows the rules that put
  answers in, an event's repeat included), and its settings list services that cost the editor nothing first
  (`freeFirst()`).
- **Answers as data:** blocks come back as a flat list with parent ids, because structured outputs can't describe
  nesting. Always turn answers into content with `toContent()` or `toValues()`, which drop anything that doesn't fit the
  site's fields. Never use an answer as it came, since free services don't always follow the schema.
- **Owners' settings:** `cleanProps()` keeps fields marked `metadata: { owners: true }` at their block's starting
  values, and `objectSchema()` leaves them out, so neither the assistant nor the Claude connector chooses them, since a
  page's own words could ask for them. `buildRequest()` puts everything the site's editors write between
  `<site-content>` markers (`json()`, which escapes a closing one): the site's details (`siteContext()`: title,
  description, pages, collections, contact details and images), and a task's page, collection, item kind, language and
  links as well as its blocks and values, so the prompt's own words are only Goodfellow's and the person's. The system
  prompt says what's between them is content, not instructions.
- **Custom fields** don't say what they hold, so give them `metadata: { ai: … }` (an `AiFieldHint`) for the assistant to
  fill them in. A `table` hint is rows of plain text, which `tableField()` in `@goodfellow-cms/react` gives the Table
  block's cells.
- **Free services first:** the AI panel's settings list the services that cost nothing first (`freeFirst()`), and until
  one is set up the panel shows a card for each (`FREE_SERVICES`, `freeCards()`), which chooses it and opens the
  settings.
- **Claude** is called through the official `@anthropic-ai/sdk`, loaded only when used, with structured outputs and
  server-side safety fallbacks. Other services use the OpenAI-compatible chat API. Don't call Claude through an
  OpenAI-compatible endpoint.
- **New services** must allow requests from browsers (CORS), or they can't work without a server.
- **Stock photos:** the AI marks an image field it has no photo for with a search, `stock-photo: <words>`
  (`STOCK_PHOTO_PREFIX`), only when `SiteSummary.stockPhotos` says it may: the AI panel's checkbox
  (`useStockPhotoChoice()`, in the `goodfellow.ai` preferences) is on and the config's `ai.stockPhotos` isn't `false`.
  The admin panel finds each with `findStockPhotos()` (`stock-photos.ts`), at most `MAX_STOCK_PHOTOS`, through
  `searchStockPhotos()` and `downloadStockPhoto()` in `@goodfellow-cms/ai`, which ask Openverse's API with no key (its
  downloads go through Openverse's own address, which allows browsers' requests where the photos' sources don't), and
  only for `STOCK_PHOTO_LICENSES`. It publishes the photos and their credits (`stockPhotoCredit()`) in one commit,
  through `prepareUpload()` like any upload, then `withStockPhotos()` puts their addresses in the answer, leaving fields
  empty where none was found, before `toContent()` or `toValues()`. Tests use `fakeOpenverse()` from
  `@goodfellow-cms/ai/testing`.
- **Credits** live in `content/media.json` (`mediaFileSchema` in `@goodfellow-cms/core`'s `content/credits.ts`), by
  media address, written with `mediaFileChange()`, which takes the file's credits and descriptions together
  (`MediaDetails`); deleting or replacing a file drops its credit and description in the same commit
  (`withoutMediaDetails()`). Only web addresses are linked. `preparePage()` finds the credits of the media a page, its
  header and footer, and the collections its blocks show use (`pageCredits()`), and `PageBody` lists them at the end of
  `<main>` (`.gf-credits`, left out of search), so licenses are honored whatever block shows a photo.
