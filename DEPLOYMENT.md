# Deploying to Vercel

This project is ready to deploy as a Vite frontend with one Vercel Node Function for the `/api/*` routes.

## Required Vercel environment variable

Create a hosted Postgres database and add this environment variable to the Vercel project:

```text
DATABASE_URL=postgresql://...
```

You can use a Postgres provider from the Vercel Marketplace, Neon, Supabase, or any hosted Postgres database. Do not use the local SQLite `prisma/dev.db` file on Vercel because serverless filesystems are not persistent.

## Dashboard deploy

1. Push this folder to GitHub, GitLab, or Bitbucket.
2. In Vercel, import the repository.
3. Add `DATABASE_URL` in Project Settings > Environment Variables.
4. Deploy.

The repository already includes `vercel.json`, so Vercel uses:

```text
Build Command: npm run vercel-build
Output Directory: dist
```

The build command generates Prisma Client for Postgres, pushes the Prisma schema to the database, and builds the Vite app.

## CLI deploy

```bash
npx vercel login
npx vercel env add DATABASE_URL production
npx vercel --prod
```

## Local development

Local development still uses the default SQLite Prisma schema:

```bash
npm install
npm run dev
```
