# Restaurant QR ordering system

Guests scan the QR on their table, order from their phone, call a waiter, and pay by UPI or card. The kitchen gets every order in writing, and the owner sees the whole floor on one page. It all runs in one n8n workflow, with Google Sheets as the database.

| Guest menu | Kitchen screen | Owner dashboard |
|---|---|---|
| ![Guest menu on a phone](docs/menu.png) | ![Kitchen screen](docs/kitchen.png) | ![Owner dashboard](docs/dashboard.png) |

## How it works

```mermaid
flowchart LR
  QR[Table QR] --> Menu[Phone menu]
  Menu -->|order + note| N8N[n8n]
  Menu -->|call waiter| N8N
  Menu -->|request bill| N8N
  N8N <--> Sheets[(Google Sheets)]
  N8N --> Kitchen[Kitchen screen]
  N8N <--> Pay[Razorpay: UPI / card]
  N8N <--> WA[WhatsApp]
  WA -->|4-5 stars| Review[Google review link]
  WA -->|1-3 stars| Owner[Owner alert]
  N8N --> Dash[Owner dashboard]
```

| # | Flow | Trigger | What it does |
|---|---|---|---|
| 1 | Menu page | `GET /menu?table=7` | Photos, prices, spice and allergy tags. Sold-out dishes are hidden |
| 2 | Order | `POST /qr-order` | Prices the order from the sheet, logs it, sends it to the kitchen, confirms on WhatsApp with the ready time |
| 3 | Call waiter | `POST /call-waiter` | WhatsApp alert to staff |
| 4 | Bill | `POST /request-bill` | Adds up unpaid orders plus tip and creates a Razorpay link. A split bill uses partial payments |
| 5 | Receipt | `POST /payment-success` | Checks the payment with Razorpay, marks orders paid, sends the receipt, asks for a rating 20 minutes later |
| 6 | Review routing | `POST /rating` | 4 or 5 gets the Google review link; 1 to 3 goes to the owner |
| 7 | Hide item | `POST /hide-item` | Marks a dish sold out from the dashboard |
| 8 | Owner dashboard | `GET /owner-dashboard?key=…` | Live tables, sales today, stock. Refreshes every minute |
| 9 | Daily report | 11 PM | Orders and sales of the day on WhatsApp |

## Try it in one command

Needs Node 24 or newer. No accounts needed.

```sh
npm run demo
```

This starts a temporary n8n with the real workflow. Google, WhatsApp and Razorpay are replaced by local mocks. Open http://localhost:4100 for links to every screen and the WhatsApp messages sent. The first run installs n8n into `.n8n/` (about 2,000 packages), so allow several minutes.

`npm test` runs the same setup and checks all 9 flows end to end. It has not been run against live Google, WhatsApp or Razorpay accounts yet, so test with your own before opening night.

## What I changed from the original template

The idea and the 9-flow design come from the public [@itkartik.ai](https://www.instagram.com/itkartik.ai) guide and n8n template. I rebuilt the workflow, both pages, the kitchen screen, the mocks and the tests, and fixed these problems:

- **Bills came to zero.** Orders were logged without a total, date or status. They now carry all three, plus an order ID.
- **Guests could set their own prices.** The order trusted prices sent by the phone. Prices now come from the sheet.
- **Tables never closed.** Nothing marked an order as paid. A payment now closes exactly the orders on that bill.
- **Payments could be faked.** The payment webhook believed any caller. The workflow now asks Razorpay before it marks anything paid.
- **Ratings never arrived.** WhatsApp replies come in Meta's own format, which the rating flow did not read. It now does.
- **Anyone could hide a dish.** That call now needs the dashboard key.
- **An offline kitchen screen lost orders.** Staff now get the order on WhatsApp instead.

## Set it up for a restaurant

You need a self-hosted n8n (tested on 2.50.20) with a public HTTPS address, because the workflow reads environment variables.

1. **Sheet:** make a Google Sheet with tabs named `Menu` and `Orders`, and import [Menu.csv](sheets/Menu.csv) and [Orders.csv](sheets/Orders.csv) into them.
2. **Variables:** copy [.env.example](.env.example), fill it in, and load it where n8n runs.
3. **Credentials:** create these in n8n with exactly these names, so the import links them:

   | Name | Type | Value |
   |---|---|---|
   | `Google Sheets` | Google Service Account API | Service account email and key. Share the sheet with that email as Editor |
   | `WhatsApp Cloud API` | Header Auth | `Authorization` = `Bearer <permanent token>` |
   | `Razorpay` | Basic Auth | Key ID and key secret |

4. **Workflow:** import [restaurant-qr-ordering.json](workflow/restaurant-qr-ordering.json) and publish it.
5. **Razorpay webhook:** event `payment_link.paid` → `https://<n8n>/webhook/payment-success`.
6. **WhatsApp webhook:** callback `https://<n8n>/webhook/rating`, your `WA_VERIFY_TOKEN`, subscribed to `messages`.
7. **Kitchen screen:** run `npm run kitchen` on a computer n8n can reach, then open it on the kitchen tablet.
8. **QR cards:** `npm install`, then `npm run qr -- https://<n8n>/webhook/menu 20 "Saffron Room"`. Print `qr-cards.html`.

## Limits to know about

- **Review routing:** Google's review policy does not allow asking only happy guests for reviews. Before using flow 6 in a real restaurant, send the review link to everyone and keep the owner alert for low ratings.
- **WhatsApp's 24-hour rule:** a guest who has not messaged your number in the last 24 hours can only be sent Meta-approved templates. That includes most first order confirmations, so register templates before going live.
- **Stock** is a number the owner keeps in the sheet. Orders do not reduce it.
- **Table links are guessable.** Someone could order for a table they are not sitting at.
- **The kitchen screen** has no login and keeps orders in memory. Keep it on the restaurant's own network.

## Code

The workflow JSON is built from [src/](src) by [build.mjs](build.mjs), so the pages and logic can be read and reviewed as normal files. Edit there, then run `npm run build`.

Dish photos are from Wikimedia Commons: [credits](docs/photo-credits.md).
