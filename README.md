# Al Jalilah – Ramadan Menu, Online Ordering & Owner Dashboard

Everything runs on **free** services that you own:

| Part | Where it runs | Cost |
|---|---|---|
| Public website: menu, Order Online, invoices, menu PDFs | GitHub Pages | free |
| Server: prices, promo codes, orders, PDF invoices, emails | Google Apps Script (your Google account) | free |
| Database: menu, prices, texts, codes, orders | A Google Sheet in your Google Drive | free |
| Order email to you (Arabic, no prices) | Gmail from your Google account (about 100 emails/day) | free |
| WhatsApp alert to you (optional) | CallMeBot, a free unofficial service | free |

**Pages**
- `index.html`: the menu in 8 languages, with **Order Online** and **Download Menu**.
- `order.html`: cart and checkout. No account is needed.
- `invoice.html`: the customer's invoice (private link).
- `admin.html`: your private dashboard (password).

**Privacy**
- Your private notification email is stored only in Apps Script → *Script Properties* (`OWNER_EMAIL`).
- It is not in this code, the website, invoices or the dashboard.
- The contact email shown on the menu is the public business email you approved (`Lara@wcateringjo.com`). You can edit it in Dashboard → Settings.

---

## One-time setup (about 20 minutes)

### 1. Website on GitHub Pages
1. Put this folder in a GitHub repository (for example `aljalilah`).
2. Go to **Settings → Pages**. Under **Build and deployment → Source**, choose **GitHub Actions**.
3. The workflow *Publish site & menu PDFs* runs and publishes the site at `https://<your-user>.github.io/aljalilah/`.

### 2. Google Sheet and Apps Script
1. Go to <https://sheets.google.com> and create a blank sheet named **Al Jalilah Orders**.
2. In the sheet, open **Extensions → Apps Script**. Delete the sample code.
3. Paste the contents of `backend/Code.gs` into `Code.gs`.
4. Click **+ → Script** to add a file named `Pricing`, and paste the contents of `backend/Pricing.gs` into it.
5. Open **Project Settings (⚙) → Script Properties** and add:
   - `OWNER_EMAIL`: your private email for new orders.
   - `ADMIN_PASSWORD`: your dashboard password (at least 10 characters).
   - `SITE_URL`: the GitHub Pages address from step 1.
6. Go back to the editor, choose the function **setup** and press **Run**.
   - Accept the Google permissions: Sheets, Drive, Docs, Gmail, external requests.
   - This creates the tabs Categories, Dishes, Items, Discounts, Orders, Settings and UI from the approved menu.
   - It never overwrites existing data.
7. Run **testNotifications**. You should receive a test email.
8. Click **Deploy → New deployment → Web app** and set:
   - *Execute as*: **Me**
   - *Who has access*: **Anyone**
9. Click **Deploy** and copy the **Web app URL** (it ends with `/exec`).

### 3. Connect the website
Put the `/exec` URL in `config.js`:

```js
window.AJ_CONFIG = { api: "https://script.google.com/macros/s/…/exec" };
```

Commit the change. The site republishes in about a minute. Online ordering, promo codes and the dashboard now work.

> When you change the Apps Script code later, use **Deploy → Manage deployments → ✎ → Version: New version**. This keeps the same URL.

### 4. Optional: WhatsApp alert for each new order
1. Follow CallMeBot's instructions at <https://www.callmebot.com> ("WhatsApp → Free API") to get your personal API key.
2. Add these Script Properties:
   - `CALLMEBOT_PHONE`: e.g. `962797735820`
   - `CALLMEBOT_APIKEY`: the key you received
3. Run **testNotifications** again.

CallMeBot is a free third-party service with no guarantee, so the order email remains the main notification. Each order records whether the WhatsApp alert succeeded.

---

## Daily use: dashboard (`/admin.html`)

- **Orders**
  - New orders, with search and status filter.
  - Statuses: New → Under Review → Confirmed → Preparing → Out for Delivery → Completed, or Cancelled.
  - Download the invoice PDF, open the customer invoice, WhatsApp the customer, or resend the email.
- **Menu & prices**
  - Change a price and press Enter.
  - Mark items sold out.
  - Add or edit dishes, sizes, units, minimums and photos (photos are stored in your Drive).
  - Past orders always keep the prices they were placed with.
- **Promo codes**
  - Types: percentage, fixed amount, free delivery, special offer on selected items.
  - Options: start and end dates, minimum order, maximum discount, usage limit, active on/off, and limits to particular customers (phone numbers) or campaigns.
- **Languages & texts**
  - Translate or edit any website text.
  - Add a new language. It appears immediately, with no rebuild; missing texts show in English.
- **Settings**
  - Accept or pause online orders.
  - Delivery areas and fees: Amman JOD 5, free above JOD 300 after discount. Add other areas with your own fees.
  - Charity meal minimum (40).
  - The Ramadan gift: threshold JOD 200, texts and options.
  - Public business details and a notification test.

The menu PDFs are rebuilt automatically within about an hour of a change. You can run the workflow by hand from GitHub → Actions. Until a new PDF is ready, **Download Menu** opens a printable version that already shows the new prices.

---

## Product photos (dashboard → Photos)

- Each dish has **one photo shared by all its sizes and weights**. An option can have its own photo when it is a genuinely different product (e.g. the charity meal with meat).
- For each product: **Upload / Replace** (from a computer or phone), check the **preview**, then **Save photo**. You can also pick a photo **From library** or **Remove** it (the elegant placeholder is then shown).
- Photos are optimised in the browser (large 1600 px and card 720 px, WebP or JPEG, normally 50–300 KB) and checked again on the server (real JPEG/PNG/WebP content, at most 1.5 MB).
- **Storage:** photos are saved as files in this GitHub repository (`img/w`, `img/t`) and published by the normal site workflow, so they load fast for everyone, stay after every redeploy, and never expose a Google Drive file or your account. The Sheet keeps only the file name. A new photo appears on the website about 3 minutes after saving; until then the placeholder is shown.
- **One-time setup:** create a fine-grained GitHub token (github.com → Settings → Developer settings → Fine-grained tokens) with access to **only** the `aljalilah` repository and the permission **Contents: Read and write**. Add it in Apps Script → Project Settings → Script Properties as `GITHUB_TOKEN`. When it expires, create a new one and replace the value.
- The full list of products and their photos is in `PHOTO-INVENTORY.md`.

## Rules built in (checked on the server)

- Prices always come from the Sheet. The browser only sends item IDs and quantities.
- Free delivery in Amman applies when the total **after discount is above JOD 300**. Exactly 300 pays the JOD 5 fee.
- Gift: orders **above JOD 200** after discount choose **one** option:
  - the hospitality service (6-hour shift), or
  - a 3 KG Kunafa tray.
- Charity meals: a minimum of 40 in total, in any combination.
- Advance notice (Jordan time): orders must be placed at least **24 hours** before the chosen delivery date and time, or **3 hours** when the delivery date falls in Ramadan (whenever the order is placed). Delivery hours: 12:00 noon to midnight, and during Ramadan 12:00 noon to 3:00 AM the following morning (a delivery between midnight and 3:00 AM belongs to the Ramadan day before it and uses the 3-hour rule). The earliest time offered to customers is always inside these hours, and the notice is never shortened (no grace period). The hours are set in `assets/pricing.js` (OPEN, CLOSE, CLOSE_RAMADAN); after changing them, run `node tools/build-backend.js` and update the `hours.*` texts. Outside Ramadan same-day delivery is not possible: a customer who picks today sees an apology with two options – call the business phone number from Settings, or move the order to the earliest available time. During Ramadan same-day delivery is accepted with 3 hours' notice. The homepage shows an "advance orders only" note under the heading (text key `home.advance`, editable under Languages & texts). A delivery time is required. Set the Ramadan start and end dates (both included) each season in dashboard → Settings → Online ordering; without dates the 24-hour rule applies. The hours can be changed there too.
- Whole Roasted Lamb – Local (JOD 252) is **flagged for your confirmation**. Customers are asked to contact you until you set its unit in the dashboard.
- Each order gets:
  - one number used as both order and invoice number: `YYMMDDNN` (e.g. `26121901`, `26121902` … restarting at `01` each day, never reused)
  - one invoice: in Arabic when the customer ordered in Arabic, otherwise in English (saved in Drive, downloadable in the dashboard)
  - an Arabic notification email to you with the customer, delivery details, products, quantities, units and notes, and **no prices**
  - protection against double submission
  - a bot trap and rate limits
- Every order is clearly **not accepted until you approve it**.
- **Suggested advance (CliQ)**: when the final total (after discounts, with delivery; a free promotional delivery counts as 0) is **strictly above JOD 50**, customers are asked for a **50 % advance** by CliQ – Bank Transfer (alias `WCATERING`, beneficiary `WAHHAJ ABURAYYAN`). It is a suggestion, not a limit: a customer may transfer less, exactly 50 %, more, or the full total. JOD 50 or less: no advance. Threshold, percentage, alias and name are in dashboard → Settings → Advance payment (CliQ). Outside Amman the delivery fee is confirmed by phone and is not part of the totals.
  - After sending the order the customer sees the order total, the suggested advance and the CliQ details (copy button for the alias). **Customers cannot report, declare or confirm a payment** – there is no button or field for it.
- **Payment ledger (dashboard → order → "Payments & invoice")**: you record each amount that has actually arrived – amount, method (CliQ, cash, bank transfer, card, other), optional reference, date received, optional internal note, your name. Any number of payments. Total received = recorded payments; **remaining = order total − total received**; payment status is calculated, never chosen: *Awaiting payment* (nothing recorded), *Partially paid*, *Paid in full* (exactly the total), *Overpaid* (the excess is shown separately as credit / refund due, not as revenue).
  - Duplicate protection: every save carries a one-time id (a double click or a network retry records it once), and the same amount + method + reference as an existing payment needs your explicit confirmation.
  - Mistakes are never deleted: **Reverse** a payment with a reason; the original stays in the history, marked reversed, and the totals are recalculated. The order history (and the Sheet columns payStatus / received / balance / approval) keep who, when, amount, method, reference and reason.
  - Orders from before the ledger: an advance you had already verified is carried over exactly (marked "recorded before the payment ledger"); a customer's earlier "I have paid" reference is shown for information only and never counted. Nothing in older orders is rewritten until you record something new.
- **Three separate states per order**: order status (New / Under review / Approved / Preparing / Out for delivery / Completed / Cancelled), payment status (from the ledger) and invoice approval (Provisional / Company approved). **Approve order & issue approved invoice** is its own button: it works for unpaid or partly paid orders, never marks anything as paid, records the date/time and your name, can only be done once, and unlocks Preparing / Out for delivery / Completed. A fully paid order is never approved automatically.
- **Two customer documents (same private link)**: before approval the customer only gets the **Provisional Order Summary** with the warning *UNAPPROVED – NOT AN OFFICIAL INVOICE* (Arabic: *فاتورة مبدئية – غير معتمدة من الشركة ولا تعتبر فاتورة نهائية.*) and the suggested advance. After approval the same link shows the **Company Approved Invoice** with total, payment history, total received, remaining balance and the payment status (PAID IN FULL / PARTIALLY PAID / AWAITING PAYMENT / OVERPAID). It is a commercial order invoice – it says it is not a tax invoice. Both can be printed / saved as PDF; the dashboard keeps both PDFs (the provisional one as made; the approved one is remade after each payment change, older copies stay in the Drive folder). No email is sent for payments or approval; "Send invoice link by WhatsApp" opens a prepared message for you to send yourself.
- **Dashboard changes reach customers at once**: every save (delivery fee, free-delivery threshold, areas, opening promotion, prices, texts) is written to the Sheet first and then gets a new catalog version. The menu and the order page load the current version each time they open, and pages already open check again when the customer comes back to the tab and every 3 minutes (during checkout only the totals change; nothing typed is lost). The server always prices orders with the current settings, and a browser still showing old figures is asked to review the new total before the order is sent. The downloadable PDF menu is rebuilt hourly; until then the menu's download link opens the live print version instead, so an outdated PDF is never offered.
- **Opening promotion (free delivery)**: dashboard → Settings → the "Opening promotion" strip under the delivery areas, one button per area (Turn ON / Turn OFF). OFF by default. The saved fee and the JOD 300 rule stay saved; past orders are never recalculated.

## Limits to know

- **Gmail:** about 100 order emails per day on a free Google account.
- **Response time:** creating the PDF invoice takes a few seconds, so customers wait about 5–15 s after "Send my order".
- **Not yet checked live:**
  - The invoice PDF's exact fonts and layout are produced by Google Docs. Check the first real order.
  - Uploaded dish photos are shown through Google Drive links (`lh3.googleusercontent.com`). Check the first upload.
  - CallMeBot WhatsApp alerts.
- **Payment:** none online. Orders are confirmed and paid as you arrange with the customer.

## For developers

```bash
node tests/pricing.test.js        # pricing engine (35 tests)
node tests/backend.test.js        # Code.gs in an Apps Script emulator
node tests/e2e.test.js            # customer site in Chromium (8 languages, 5 screen sizes)
node tests/admin.e2e.test.js      # dashboard in Chromium
node tests/ledger.test.js         # payment ledger, approval, provisional / approved documents (emulator)
node tests/ledger.e2e.test.js     # the same in Chromium (Android, iPhone, desktop; 8 languages)
npm test                          # everything
node tests/server.js 8080         # local site + emulated backend (password: test-password-123)
node tools/build-pdf.js           # build the menu PDFs
node tools/make-catalog.js        # rebuild data/catalog.json from tools/seed/
node tools/build-backend.js       # copy assets/pricing.js → backend/Pricing.gs
```

See `PHOTO-CREDITS.txt` for photo sources.
