This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Public page visibility

Apply [Step 36](supabase/migrations/Minton3T-Step36-PublicPageVisibility.sql), [Step 38](supabase/migrations/Minton3T-Step38-RankMovementVisibility.sql), and [Step 39](supabase/migrations/Minton3T-Step39-RequireVisiblePublicPage.sql) to Supabase before deploying the visibility feature. Admins can show or hide Leaderboard, Points, and Rank Movement under **Public page visibility** in `/dashboard`. At least one page must remain visible; both the admin UI and the database reject a change that would hide every page.

## Player registration

Apply [Step 40](supabase/migrations/Minton3T-Step40-PlayerRegistration.sql) to Supabase before using **Tambah Player** in `/dashboard`. Registration assigns a private `101YYMMNNN` ID using the month in Asia/Jakarta. It starts at `001` for a month with no existing IDs and reserves IDs found in the player directory, registration aliases, and staged imports. The admin can register an existing unregistered profile without creating a second player.

Apply [Step 41](supabase/migrations/Minton3T-Step41-PlayerDirectory.sql) to enable **Daftar Player**. The directory shows canonical profiles and their registration IDs to admins and supports searching by name or ID and filtering by registration status.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
