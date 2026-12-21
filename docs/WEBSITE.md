# Company website (draft)

The public website for luxesignaturerealestate.com is part of this app, like the mail app. Any address that starts
with `test.` shows the website instead of the CRM (`SITE_HOST` in `next.config.ts`; pages in `src/app/site`).
The CRM address does not show it.

## Putting it on test.luxesignaturerealestate.com

1. **Vercel**: open the project → Settings → Domains → Add → `test.luxesignaturerealestate.com`. Vercel shows the
   DNS record it wants (normally a CNAME to `cname.vercel-dns.com`, or a project-specific value).
2. **GoDaddy**: My Products → the domain → DNS → Add record:
   - Type `CNAME`, Name `test`, Value: what Vercel showed, TTL 1 hour.
3. Wait until Vercel shows the domain as valid (minutes, sometimes up to an hour). Vercel issues the HTTPS
   certificate itself.

## What it shows

- **Listings**: the CRM listings with the **Website** portal turned on (listing → Portals), while the listing is
  active with a valid DLD permit and seller agreement. Photos come from the listing. Until there is at least one,
  the site shows made-up sample homes, each marked "Sample".
- **Buy and Rent**: a listing set to "Listing for: For rent" in the CRM shows on `/rent` instead of `/properties`.
  Its asking price is the yearly rent, with the number of cheques and whether it is furnished. Rental enquiries
  become "Tenant" leads. Rentals can't start a sale deal, and the portal feed marks them as rent.
- **Company details** (footer, contact page): the CRM company settings (legal name, ORN, address) and the company
  WhatsApp number from Admin → Meta & WhatsApp.
- **Enquiry forms** (home, listing, sell, contact): each enquiry becomes a CRM lead with source "website". An
  enquiry from a listing page goes to that listing's agent; others go to the team pool like other inbound leads.
  Limits: 5 enquiries per network address per hour, 300 in total per hour, and a hidden field that catches robots.

## While it is a draft

- Search engines are told not to list it (`noindex` on every page and `robots.txt` disallows everything).
- A bar at the top says it is a draft.

## Going live later

1. Add `www.luxesignaturerealestate.com` (and the bare domain) in Vercel, and change `SITE_HOST` in
   `next.config.ts` to include them.
2. Remove the draft bar in `src/app/site/layout.tsx` and the sample homes in `src/lib/services/website.ts`.
3. Allow search engines on the website only: the `X-Robots-Tag` header in `next.config.ts`, the `robots` metadata in
   `src/app/site/layout.tsx`, and `src/app/robots.ts` (keep the CRM, mail and API addresses unlisted).
4. Point the domain's records at Vercel in GoDaddy, replacing whatever hosts the current site.

## Stock photos (for now)

Until we have our own photos, the site uses free Unsplash photos of Dubai (Unsplash licence: free for business use, no credit needed), in `public/site/photos/`:

- `dubai-skyline.webp` is the home page banner.
- The six sample homes use them (`SAMPLE_LISTINGS` in `src/lib/services/website.ts`).
- Off-plan projects show one of them, picked by `projectPhoto()` in `src/app/site/ui.tsx`, because projects in the CRM have no images yet.

Real listings always show their own photos from the CRM. The logo and favicon are in `public/site/`. Photos of our
own office (About and Contact pages) are in `public/site/office/`.

## Privacy policy

`/privacy` (`src/app/site/privacy/page.tsx`, linked in the footer) is the Privacy Policy URL of the company's Meta app;
its `#delete` section is the data deletion instructions. Meta's crawler (`facebookexternalhit`) is allowed to read that
one page in `src/app/robots.ts`. Update the text and its "Last updated" date when what we collect or who we share it
with changes, and when the site moves to the main domain, change the URL in the Meta app.
