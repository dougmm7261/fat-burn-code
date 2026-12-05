# Fat Burn Code

Fat Burn Code is a 90-day dashboard based on Doug Allen's journal. It tracks daily actions and trends, shows a new excerpt from the book each day, and offers check-in prompts based on the user's recorded activity.

## Source

- `web/index.html` contains the dashboard. `public/` contains its styles, application logic, and attributed journal excerpts. Quote page numbers refer to the supplied book edition's physical PDF pages.
- `app/api/progress/route.ts` reads and writes check-ins and settings using the signed-in ChatGPT user's Site-specific identifier.
- `db/schema.ts` and `drizzle/` define the D1 tables and deployment migration. Weights and water volumes are stored in kilograms and liters. Display units are user preferences.

## Run locally

Use Node.js 22.13 or later and Git. From this directory, install dependencies and build the Worker.

```sh
npm run install:ci
npm run build
```

Apply the first migration to the local preview database once, then start development mode.

```sh
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_fat_burn_progress.sql
npm run dev
```

At the local URL printed by the server, visit `/signin-with-chatgpt?return_to=/` to use the preview's mock sign-in. The local database is separate from the hosted database.

## Publish

The repository's `.openai/hosting.json` links this checkout to ChatGPT Sites. Use the Sites source and publication workflow to push the source, package the build and migrations, and publish the matching commit. ChatGPT Sites applies D1 migrations for the hosted database during deployment.
