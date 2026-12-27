# ThaliTrack — Text-First Indian Diet & Macro Tracker

React Native (Expo SDK 58 + TypeScript + Expo Router) app with a Node.js + Express + Prisma + **PostgreSQL** backend powered by **Sarvam AI (`sarvam-105b`)**, web-search nutrition verification, and warm **Light & Dark mode** themes.

> **Not medical advice.** Sample foods are marked `unverified_sample`. Web-verified foods show their source link and LLM verification note. Consult a qualified doctor or registered dietitian for medical or dietary guidance.

## Quick Start

### 1. Start PostgreSQL (Docker)
Start **Docker Desktop**, then run:
```powershell
docker compose -f server/docker-compose.yml up -d
```

### 2. Push Schema & Seed 30 Sample Indian Foods
```powershell
npm --prefix server run prisma:push
npm --prefix server run import-foods
```

### 3. Run the Backend Server (listens on `0.0.0.0:4000`)
```powershell
npm --prefix server run dev
```

### 4. Run ThaliTrack in Expo Go (Same Wi-Fi)
```powershell
npx expo start
```
Scan the QR code with **Expo Go** (SDK 58). The app auto-detects your PC's Wi-Fi IP (`http://<your-PC-IP>:4000`). If unreachable, open **Profile** (person icon on Home) to set `http://<your-PC-IP>:4000`.

## How Food Lookup & Caching Works
1. User types free text in English, Hindi, Telugu, or mixed (e.g., *"3 spoons of palao with mutton curry"*).
2. **Sarvam 105B** parses items, quantities, units, and meal type as strict JSON.
3. Each item is matched against the **PostgreSQL** `Food` table first.
4. If not in the DB, the backend searches the web (**Tavily** if `TAVILY_API_KEY` is set, otherwise free **DuckDuckGo + OpenFoodFacts**), asks **Sarvam 105B** to verify nutrition grounded strictly in the retrieved snippets, validates macro plausibility in code, and **caches the new food into PostgreSQL** (`source: "web_verified"`) so future logs hit the DB directly.
5. Final calories, protein, carbs, and fat are always **calculated in code** (never raw LLM arithmetic).

## Features
- **Single-screen daily flow (no bottom navbar)**: View your calorie ring & macros, type a meal (with inline green `Sarvam 105B` review & confirm card right below), see today's logs, read your **Daily AI Recap**, and tap any day in the **Last 7 Days** strip — all on one screen. **Search DB**, **Saved Meals**, **Add Custom Food**, and **Settings/Profile** open cleanly in modals or stack screens.
- **Email authentication & separate sessions**: Register / Sign In / Sign Out backed by PostgreSQL `Session` tokens (`scrypt` password hashing, SHA-256 hashed Bearer tokens, 30-day expiry). Every user has completely isolated meal logs, saved meals, summaries, and streaks.
- **Light & Dark Mode**: Follows your device appearance by default, with a quick sun/moon toggle on **Home** and **Auth**, plus a **Light / Dark / System** selector in **Settings & Profile**.
