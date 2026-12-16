# Production answers over HTTPS with Caddy and its local authority

Production on the owner's Mac ([ADR 0009](0009-production-on-the-owners-mac.md)) answered on plain HTTP at `http://repetitor.local:8080`. Passwords and session cookies crossed the Wi-Fi unencrypted, so anyone on the network could read them. Now Caddy answers at `https://repetitor.local` on ports 443 and 80 and passes requests to the app inside Docker. The config is `deploy/Caddyfile`, a service in `deploy/compose.yaml`.

**Why Caddy:** it is one container with one short config. It makes the certificates, renews them and sends plain `http://` to `https://` with no script of ours. Nginx or Traefik would need a separate tool for the certificates.

**Why a local authority and not Let's Encrypt:** `repetitor.local` is not a public name, so no public authority can sign it. Caddy's `tls internal` makes its own authority. The authority's root is valid for 10 years; the server certificate lives 12 hours and Caddy renews it by itself. The cost is a single step on each device: it trusts the root once (README, «HTTPS»). A public domain with a DNS challenge would avoid that step, but production has no domain (ADR 0009).

**Why the app has no published port:** first the app kept port 8080 on `127.0.0.1` for the Mac's own checks, but macOS resolves its own `repetitor.local` to `127.0.0.1` too, so the old address still opened on the Mac and its sign-in failed. Now the app publishes no port: every request, the Mac's included, goes through HTTPS, and `prod:status` asks `https://repetitor.local/health`. Docker checks the health inside the container, and the worker talks to the app on the compose network, as before.

**Why Caddy sends `upgrade-insecure-requests`:** behind Caddy, `wrangler dev` sees each request as `http`, and the API builds upload and file links from the request's address. A page on `https` may not send a file to an `http` link, so uploads failed as if the network were down. The `Content-Security-Policy: upgrade-insecure-requests` header makes the browser ask for those links over `https`. The link's signature does not cover the address, so it stays valid. The worker gets its links from `http://app:8080` inside Docker and is not affected. The API reading the forwarded scheme is the proper fix; it is a separate request.

**Where the authority lives:** in the Docker volume `airepetitor-caddy-data`. The backup service copies it with the data, so a restored Mac keeps the root every device already trusts. Caddy runs in a container and cannot write to the trust store of the Mac (`skip_install_trust`), so the owner installs the root by hand, as the README says.

**Better Auth:** `BETTER_AUTH_URL` becomes `https://repetitor.local`. `BETTER_AUTH_TRUSTED_ORIGINS` lists `https://repetitor.local` and `http://repetitor.local`: behind Caddy, `wrangler dev` rewrites the request to its own `http` scheme, so the sign-in sees an `http` origin. This opens nothing, because Caddy serves no page over `http`; it redirects every `http` request to `https`. With an `https` address Better Auth marks its cookies `Secure` ([ADR 0002](0002-better-auth.md)).

**Consequences:**

- A device that has not trusted the root sees a warning until it does.
- The certificate names only `repetitor.local`. An address with the Mac's network number gives a warning, so devices must find the name with Bonjour.
- Caddy's image is pinned and the updater does not follow it, like the backup service; a new version is a change of `deploy/compose.yaml`.
