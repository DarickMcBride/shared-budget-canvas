# Google Apps Script Bridge Setup (2 Minutes)

This bound Apps Script lets your iPhone PWA read and write directly to your live Google Sheet without any external servers or Google Cloud OAuth setup.

## 1. Paste `Code.gs`
1. Open your **Shared Budget** Google Sheet on desktop.
2. Click **Extensions → Apps Script**.
3. Delete any starter code in `Code.gs`, paste the entire contents of [`apps-script/Code.gs`](./Code.gs), and click **Save** (Ctrl/Cmd + S).

## 2. Set Your Household PIN
1. In the left sidebar of Apps Script, click **Project Settings** (the gear icon).
2. Scroll down to **Script Properties** and click **Add script property**.
3. Enter:
   - **Property**: `HOUSEHOLD_PIN`
   - **Value**: Choose any PIN or passcode (e.g. a 6-digit code or short passphrase).
4. Click **Save script properties**.

## 3. Deploy as a Web App
1. Click **Deploy → New deployment** (top right).
2. Click the gear next to "Select type" and choose **Web app**.
3. Configure:
   - **Description**: `Shared Budget Canvas Bridge`
   - **Execute as**: **Me**
   - **Who has access**: **Anyone** *(required so iPhone Safari can reach the endpoint without Google iframe cookie loops; all data requests require your `HOUSEHOLD_PIN`)*
4. Click **Deploy** and approve the Google permissions prompt ("Review permissions" → choose your Google account → "Advanced" → "Go to ... (unsafe)" → "Allow").
5. Copy the **Web app URL** (starts with `https://script.google.com/macros/s/.../exec`).

## 4. Connect Your iPhone (and Add to Home Screen)
1. Open your deployed GitHub Pages URL in **iPhone Safari**.
2. Paste your **Web app URL** and enter your **Household PIN**, then tap **Connect**.
3. Tap Safari's **Share** button → **Add to Home Screen** for a full-screen native app experience.
4. Optional: Open **Settings** inside the app and tap **Copy iPhone Setup Link** to text a 1-tap setup link to other household members (the link pre-fills the URL via a local `#setup=` hash and still asks for the PIN).
