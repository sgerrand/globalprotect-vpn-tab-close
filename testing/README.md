# Testing

`fixtures/` holds fake GlobalProtect sign-in pages. They use a fake cookie
and do not open the GlobalProtect app when they load.

## Automated

```sh
bun run test:e2e
```

This loads the extension into a throwaway headless Chrome and checks that:

- a successful sign-in tab closes when you switch tabs
- a failed sign-in tab stays open
- a page Chrome loaded in the background (prerender) still closes once shown
- a page that comes back from the back/forward cache still closes

Headless Chrome can't click "Allow" in the extension's prompt or lose focus
to another app, so check those by hand.

## Manual

### Serve the fake pages

```sh
python3 -m http.server 8080 --directory testing/fixtures
```

- Success page: <http://localhost:8080/SAML20/SP/ACS/>
- Failed sign-in page: <http://localhost:8080/SAML20/SP/ACS-failure/>

### Checks

1. Load the extension unpacked from `chrome://extensions`.
2. Open the success page. Click the extension icon. It should say
   "GlobalProtect sign-in page found". Click **Close these tabs
   automatically** and allow access.
3. Switch to another tab. The success page tab should close.
4. Open the success page again, then switch to another app. The tab should
   close, and Chrome should show the tab you used before it.
5. Open the failed sign-in page. Switch to another app. The tab must stay
   open.
6. Remove `localhost:8080` in the extension menu. Open the success page and
   switch tabs. The tab must stay open.

### Check with a real sign-in

The fake pages can't show Chrome's "Open GlobalProtect?" prompt without
sending fake data to the GlobalProtect app. Clicking "click here" on a fake
page does that, and the app will reject it. Don't do it while connected.

So check the prompt with a real sign-in:

1. Use a Chrome profile where you have never ticked **Always allow** in the
   "Open GlobalProtect?" prompt for your VPN site. A new profile works.
   Load the extension there and turn it on for your VPN site.
2. Sign in to GlobalProtect. When the "Open GlobalProtect?" prompt shows,
   wait a few seconds. **The tab must stay open while the prompt shows.**
3. Click **Open GlobalProtect**. The VPN should connect, and the tab should
   close once GlobalProtect takes focus or you switch tabs.

If the tab closes while the prompt is showing, the focus trigger is not safe
on your platform. Please open an issue with your OS and Chrome version.
