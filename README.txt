CypherX Dollar — One‑click Add to TronLink
=========================================

Files in this folder:
- index.html       (static page with "Add to TronLink" button)
- cypherx.png      (token logo)

Instructions
-----------
1) Edit index.html and replace the placeholder:
   T_REPLACE_WITH_YOUR_CONTRACT
   with your actual TRC‑20 contract address (starts with T...).

2) Host the folder anywhere static:
   - On your VPS with Nginx: copy the folder to /var/www/cxd and point a server block.
   - GitHub Pages: create a repo, add these files, enable Pages.
   - Netlify: drag‑and‑drop this folder.
   - Cloudflare Pages / Vercel: deploy as a static site.

3) Share the URL with users.
   On desktop: open in Chrome/Brave with TronLink extension installed.
   On mobile: open inside TronLink's in‑app browser.

4) Optional: Verify your token on TronScan so wallets fetch logo/metadata automatically.

Notes
-----
- The page uses the injected provider (TronLink) to call `wallet_watchAsset` (TRC20).
- The logo is served as /cypherx.png next to index.html.
