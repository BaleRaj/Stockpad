# StockPad

A client project — a full-stack inventory management system built for a 
refurbished electronics reseller business in Mumbai.

## Project background

Client needed to replace a WhatsApp + notebook based system that was 
breaking down as their inventory grew. Built a complete business management 
tool from scratch, deployed on their local machine.

## What I delivered

- Inventory tracking for laptops (individual units) and components (by quantity)
- Barcode label generation and USB scanner integration for fast item lookup
- Two intake flows — bulk supplier purchases and customer buybacks  
- Sales with barcode scanning, price negotiation, and instant invoice generation
- GST invoicing with CGST/SGST breakdown and cash/GPay/credit payment tracking
- Company masters with autocomplete search and auto-fill of GST and location
- Daily expense tracking split by Cash and GPay
- Worker attendance, daily wages and advance tracking
- Day summary — cash in hand, GPay received, credit outstanding, profit
- Company-wise analysis — purchases from each supplier, sales to each buyer, 
  credit pending and net position
- Login page so only authorised users can access the system
- Self-hosted on client's Windows laptop with auto-start on boot

## Tech stack

Next.js 16 · TypeScript · PostgreSQL · Prisma ORM · NextAuth.js

## Running locally

1. Clone the repo
2. `npm install`
3. Copy `.env.example` to `.env` and fill in your PostgreSQL credentials
4. `npx prisma migrate dev`
5. `npm run dev`